# Keeper redundancy without double-signing (v22-infra, 21 Dec 2026)

## Goal
Two keeper hosts (different providers/regions). At most one signs; if it dies the other takes over by itself. Invariant **NDS**: for any intent (a liquidation of a leg, a crank), no two signed transactions from different keeper instances can both land. Liveness: takeover within about 90 s of the leader's last renewal.

## Pieces
1. **Arbiter**: a Cloudflare Worker + one Durable Object per lease name (e.g. `devnet/keeper`). It is in a third failure domain (neither keeper host). A DO is single-threaded and its storage writes are durable before the reply leaves (output gate), so every reply reflects a linearizable state. State: `{holder, epoch, expiresAt, ceiling, drainFloor}`. Requests are HMAC-SHA256 signed with a per-lease secret (body includes ts; replies older than 30 s or replayed nonces refused).
   - `acquire(holder, ttl)`: if no holder, or `now > expiresAt`, or holder == me: on a holder change `epoch += 1`, `drainFloor = max(drainFloor, ceiling)` (the old epoch's last acked ceiling); returns `{epoch, drainFloor, expiresAt}`.
   - `renew(holder, epoch, ceiling)`: only if holder and epoch match and `now <= expiresAt`; sets `expiresAt = now + ttl`, `ceiling = max(ceiling, stored)`; returns the stored ceiling. Anything else -> `lost`.
   - `release(holder, epoch)`: sets `expiresAt = 0` (ceiling kept, so the next holder still drains).
2. **Lease agent** (keeper container entrypoint, `src/lean/lease-agent.ts`): acquire loop; on acquire it waits until the chain's confirmed block height > `drainFloor + EXPIRY_MARGIN` (the same expiry rule as tx.ts checkTx), then writes the lease file and starts the keeper service. Every `renewMs` (3 s) it reads `getLatestBlockhash().lastValidBlockHeight = L` and renews with `ceiling = L + SLACK` (SLACK 60 blocks), then rewrites the lease file `{epoch, ceiling (acked), deadlineMs = local send time + ttl - margin}` (atomic rename). On `lost` or a renewal not acked by its deadline: delete the lease file, SIGTERM the service (SIGKILL after 20 s), go back to acquiring.
3. **Sign guard** (`src/lean/lease-guard.ts`, called inside the two signing sites, tx.ts `signIxs` and pyth-pusher `send`, after the blockhash is fetched and before `tx.sign`): when `LEAN_LEASE_FILE` is set, refuse to sign unless the file exists, its epoch == `LEAN_LEASE_EPOCH` (given to the child at start), `lastValidBlockHeight <= ceiling`, and `Date.now() < deadlineMs`. Refusal = an error before signing: nothing is in flight. Without `LEAN_LEASE_FILE` (single host, Mac) behaviour is unchanged.

## Why NDS holds (no clock assumptions)
- Every transaction of epoch e is signed with `lastValid <= ceiling(e)`, and `ceiling(e)` was stored at the arbiter before that signature existed (the guard uses only acked values).
- `ceiling(e)` can only grow through a renewal accepted while e is the current epoch. Once epoch e+1 exists, e's renewals are refused, so `drainFloor(e+1) >= ceiling(e)` is final.
- Epoch e+1 signs nothing until the chain block height > `drainFloor + 5`. A transaction with `lastValid < height` can never be included. So when e+1 signs its first transaction, every transaction of epoch e is either already on chain (and the new leader reads that state before acting, e.g. the position is no longer liquidatable) or dead for ever. Re-sending old identical bytes (tx.ts) cannot revive them.
- A frozen/paused old leader that wakes up later: a fresh blockhash then has `lastValid > height > drainFloor >= ceiling(e)` -> the guard refuses; an old cached blockhash is already expired on chain. The wall-clock deadline is hygiene, not part of the proof.
- Trust assumptions (ASSUMED): the RPC's `lastValidBlockHeight` and block height are honest (they come from our configured providers; a lagging node only makes the new leader wait longer); the arbiter is linearizable (Cloudflare DO guarantee).

## Liveness / cost
Takeover time after the leader dies ~= ttl (15 s) + (150 + SLACK + 5 blocks) x ~0.4 s ~= 15 + 86 s. Market data stays fresh meanwhile only if the pushers run (they are active-active, below). Deploys: rolling (standby first), costing one takeover gap per leader restart (a clean-handover optimisation is possible later: the leader settles its in-flight set, releases with `drainFloor = current height`).
If the arbiter is unreachable: the leader cannot renew -> stops signing at its deadline; nobody signs until the arbiter is back (fail closed). Accepted: liquidation gap over a double-sign risk.

## Pushers
- Pyth majors: active-active on both hosts (staggered). Safe: the pusher skips a feed whose chain publishTime >= Hermes', and Pyth-signed updates for one publish time are identical, so there is no conflicting write; cost = up to 2x fees.
- First-party feeds (our own sources, see PRICE-SOURCES-MAP.md "Gap"): single writer per feed group through the same lease (no drain needed if the target account enforces a monotonic sequence/publish time; with no such check, the drain applies too).
