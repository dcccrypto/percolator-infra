# The first three mainnet alarms

A watcher that only reads, and holds no key. It rings until somebody answers. **How a phone rings is not chosen yet:** the plug writes down that it would have rung.

| alarm | rings when |
|---|---|
| 1. vault | a vault of the launch Core holds less tokens than its accounts record (every exchange of the program, every market in it), or the vault account is frozen, delegated, closable or another token |
| 2. change | a program's code, upgrade key or last-changed slot differ from what was recorded; a multisig's members, threshold, wait or spending limits; a new or open proposal; an upload (buffer) of one of our keys; any role in the price relay, price program, launcher, relay, pool limits, market or loss buffer |
| 9. silence | the watcher's heartbeat is old: process, computer, network, both nodes or the ringing itself is gone |

Also: a node that does not answer (3 times), stands still or lags, or leaves accounts out of its list.

## Run it
On a computer that is not the one that runs the robots. Node 22, `npm ci` in `mainnet-setup/`.

```
export ALARM_NODE_1=...  ALARM_NODE_2=...          # two providers; their keys stay in the environment
node alarms/record.mjs --plan ~/setup/plan.json --dir ~/alarms    # once; read the output against the set-up sheet
node alarms/watch.mjs --dir ~/alarms               # every minute, for good (a service that restarts it)
ALARM_BEAT_URL="URL URL"                           # optional: dead-man's switches at other companies (two, so that one away silences nothing)
node alarms/deadman.mjs --dir ~/deadman --beat ~/alarms/beat.json --plug WAY.mjs[,WAY.mjs]   # the same job from here or another computer
node alarms/answer.mjs ID --state ~/alarms --by NAME
touch ~/alarms/drill                               # a test ring: fire it and see the phone ring
```
`deadman.mjs` does not start without `--plug` (`--plug none` for practice: it calls nobody).
`plan.json` of the set-up has no secret; the folder `keys/` next to it does and is not needed here.

After a change that was ours (an upgrade, a new signer, a cap): `node alarms/record.mjs --dir ~/alarms`. Until then it rings again after every answered hour. The running watcher reads the new record at its next pass; after editing `watch.json`, restart it.
For another chain, write `watch.json` by hand: `genesis`, `core`, `dexes` (at least one), and as much of `programs`, `multisigs`, `accounts`, `bufferAuthorities` as there is; then `record.mjs --dir`. Alarm 1 reads the launch Core's account layouts: today's devnet set runs an older Core (other sizes), so there alarm 1 rings "cannot read".

`watch.json` may also set `repeatSeconds` (120), `quietSeconds` (3600, after an answer), `everySeconds` (60) and `plug`.

## What rings, and how often
One alarm for each kind, with a count: vault short, vault account, what the watcher cannot see of the vault, program, role, proposal, upload, program made longer, cannot see, broken way. Each message starts with what to do first, then says whether both nodes or only one see it, and whose exchange or market it is.

- Something new or worse in a kind rings at once, also what had gone and is back. An answer from a phone covers what that ring told, nothing that came after; `answer.mjs` covers everything rung so far.
- Two kinds can be caused by anybody for a few cents: an upload in our name, and a program's account made longer (its "last changed" slot moves, its code does not; the code hash leaves out trailing zeros). Each rings at most once an hour, and after an answer stays quiet until there is a new one. A real change is another kind and rings at once.

## The plug
A file like `plugs/none.mjs`: `ring(alarm)` returns a receipt, `answered(receipt)` says who answered. Name it as `"plug"` in `watch.json`. Name **two or more** (`"plug": ["a.mjs", "b.mjs"]`) so that one service being away silences nothing: all are rung, an answer on any counts, and a way that fails to ring twice, or to say three times whether it was answered, is told through the others. A plug's error messages must not hold its keys: they are logged.

## What it does not see
- On an exchange with more than 99 accounts, the vault must be read at the same slot as the program's list. A node (or a balancer in front of several) that never answers both at one slot makes it ring CANNOT TELL after three passes; it does not guess. How often a given provider does this on a large exchange is not measured.
- Some role state: our seat's trading keys, the launcher's feed list and market record, a relay source that is retired. Changing these takes the admin multisig, so its proposal rings first.
- Money taken out in a way the books follow (a withdrawal by somebody who may, or a program fault that books it): that is alarm 7.
- Money of the loss buffer between its holders, and the launcher's fee split: only what Core records against its vault.
- Two providers that both lie, or a computer that is taken over.
- Uploads (buffers) need a node that answers `getProgramAccounts` for the program loader: the public devnet and mainnet nodes did on 30 Dec 2026, solana-rpc.publicnode.com refused without a token. A node that refuses rings as "cannot see".
- Alarm 1 reads every account of Core each minute, from both nodes: 424 bytes a market, 904 a portfolio. With many thousands of portfolios that is gigabytes a day; watch the provider's limits.
- A change that happens and is undone between two passes, except where a counter shows it (proposals made, last-changed slot).
- A loss that the books record as they should (a price pushed or forged, a pool that loses to its rule): the three alarms compare money with books and settings with records, not prices or results.
- Markets that others create are counted by alarm 1; their roles are not watched by alarm 2.

## Tests
`node --test 'alarms/test/*.test.mjs'` (no chain). `alarms/test/chain.mjs` runs the set-up on a practice chain, then a quiet day and planted faults; CI runs both (`mainnet-alarms`). The vault fault is planted in one node's answer, because the real program does not lose money on demand; the others are real transactions.
