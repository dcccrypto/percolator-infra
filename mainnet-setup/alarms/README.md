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
ALARM_BEAT_URL=...                                 # optional: a dead-man's switch at another company
node alarms/deadman.mjs --dir ~/deadman --beat ~/alarms/beat.json  # the same job from here or another computer
node alarms/answer.mjs ID --state ~/alarms --by NAME
touch ~/alarms/drill                               # a test ring: fire it and see the phone ring
```
`plan.json` of the set-up has no secret; the folder `keys/` next to it does and is not needed here.

After a change that was ours (an upgrade, a new signer, a cap): `node alarms/record.mjs --dir ~/alarms`. Until then it rings again after every answered hour. The running watcher reads the new record at its next pass; after editing `watch.json`, restart it.
An upload (buffer) that has been answered stays quiet: anybody can leave one in our name, and only a multisig proposal closes it.
For another chain, write `watch.json` by hand: `genesis`, `core`, `dexes` (at least one), and as much of `programs`, `multisigs`, `accounts`, `bufferAuthorities` as there is; then `record.mjs --dir`. Alarm 1 reads the launch Core's account layouts: today's devnet set runs an older Core (other sizes), so there alarm 1 rings "cannot read".

`watch.json` may also set `repeatSeconds` (120), `quietSeconds` (3600, after an answer), `everySeconds` (60) and `plug`.

## The plug
A file like `plugs/none.mjs`: `ring(alarm)` returns a receipt, `answered(receipt)` says who answered. Name it as `"plug"` in `watch.json`.

## What it does not see
- On an exchange with more than 99 accounts, books and vault are two reads: heavy traffic can hide a small shortfall for some passes, or ring for one that is not there. Up to 99 they are read in one question.
- Some role state: our seat's trading keys, the launcher's feed list and market record, a relay source that is retired. Changing these takes the admin multisig, so its proposal rings first.
- Money taken out in a way the books follow (a withdrawal by somebody who may, or a program fault that books it): that is alarm 7.
- Money of the loss buffer between its holders, and the launcher's fee split: only what Core records against its vault.
- Two providers that both lie, or a computer that is taken over.
- Uploads (buffers) need a node that answers `getProgramAccounts` for the program loader: the public devnet and mainnet nodes did on 30 Dec 2026, solana-rpc.publicnode.com refused without a token. A node that refuses rings as "cannot see".
- Alarm 1 reads every account of Core each minute, from both nodes: 424 bytes a market, 904 a portfolio. With many thousands of portfolios that is gigabytes a day; watch the provider's limits.
- A change that happens and is undone between two passes, except where a counter shows it (proposals made, last-changed slot).
- Markets that others create are counted by alarm 1; their roles are not watched by alarm 2.

## Tests
`node --test alarms/test/offline.test.mjs` (no chain). `alarms/test/chain.mjs` runs the set-up on a practice chain, then a quiet day and planted faults; CI runs both (`mainnet-alarms`). The vault fault is planted in one node's answer, because the real program does not lose money on demand; the others are real transactions.
