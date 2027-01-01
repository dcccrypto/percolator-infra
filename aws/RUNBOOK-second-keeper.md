# Two keepers in two homes (devnet)

For the operator, after the launch. All steps run from the checkout that applies (`local.auto.tfvars`, tofu backend). Devnet only.

## What runs where (by `devnet.tfvars` and `RUNBOOK-failures.md`, 1 Jan 2027; the chain was not read for this)
| Duty | Mac | AWS | If the Mac loses power |
|---|---|---|---|
| saver (marks, seats under their line, a pool past its stop) | signs, key `HzXi7byo` | signs, key `BcHFvpdh` | covered, **but only while there is a price** |
| prices (2 of 3 price keys must post) | the robot of key 0 | seat a posts with key 1, seat b with key 2 | both seats go on: two of three, no spare |
| fills (2 of 3 price servers) | server 1 | servers 2 (seat a) and 3 (seat b) sign | servers 2 and 3 go on, no spare |
| helper (first prices, empty markets, owners' closes on the chain, ended markets, fees) | signs, key `4ztqXPi1` | signs, key `CgnbFAdC` | covered |

While the Mac is off, one more failure stops trading (`RUNBOOK-failures.md`).

## What this change adds (all off until a step turns it on; merging it plans nothing)
- A helper in the main task beside the saver: own key (parameter `helper-keypair`), own Linux user, dry first. It asks the **keyed node itself** (the saver's url): from AWS the free nodes refuse account lists, so without it the helper would run and see nothing. Needs `saver_keyed_node = true`.
- `quiet_keepers`: the task asks the chain who has signed lately and says `KEEPER-QUIET` for one that stopped; one alarm for savers, one for helpers.
- The outside watch asks the same of the three keepers; `keeper-ages.mjs` prints their ages for a drill.

## Order of steps
As `devnet.tfvars` and `aws/watch/outside-watch.json` stand: 0 to 4 are done. 5 is not (`quiet_keepers` is not set), nor is 6 (no `helper:aws` in `keepers`). `step.py` is held (`devnet/hold.tf`).

Each `step.py` command applies only what it names, checks the logs, and has `step.py back`. Commit `devnet.tfvars` after each.

| # | Do | See | Way back |
|---|---|---|---|
| 0 | Price seats: `step.py price-live a`, then `b` (existing commands). Later, for fills: `orders-live` (existing; it moves that server off the Mac) | `PFP LAND` lines | `back` |
| 1 | Merge; take the digest of the `images` run; `step.py indexer-new sha256:<d> lean-b99be257.sqlite` (the copy named in `devnet.tfvars`; `keeper-image` is refused while one is named. A new indexer in that image wants a new copy name: `RUNBOOK.md`) | indexer listens, saver and outsider report. Indexer and limit store away about 5 min: **not in a busy hour** | `back` |
| 2 | `umask 077; D=$(mktemp -d); node aws/scripts/new-keys.mjs "$D" helper-keypair; aws/scripts/put-secrets.sh "$D"`; keep the printed address; `rm -rf "$D"`; send it 2 devnet SOL (under 1 the outsider raises the alarm: about 20 days) | `stored: /percolator-devnet/helper-keypair` | delete the parameter |
| 3 | `step.py helper-on <address>` | `"keeper":"helper","mode":"dry"` with `"markets"` above 0 (the step checks it); no ALERT. Watch 30 min: `markets` as the saver's | `back` |
| 4 | `step.py helper-live` | `"mode":"live"`; `keeper-ages.mjs` and the chain show the address signing | `back` |
| 5 | `step.py quiet-watch saver:mac=HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912 helper:mac=4ztqXPi1cURA2EoK7LJpjE88m236kxynLDvkRxRXGjcU` (check first that these are still the Mac's keys) | no `KEEPER-QUIET` line for 30 min | `back` |
| 6 | PR: add `helper:aws=<address>` to `keepers` in `aws/watch/outside-watch.json`, and a `wallets` line for it | `node aws/watch/keeper-ages.mjs` shows four | revert |
| 7 | On the Mac, run `node aws/watch/outside-watch.mjs` every 10 min from the Mac's own watch, to its phone channel | it names a stopped AWS keeper | take the job out |

Step 7 matters: GitHub runs the scheduled outside watch far less often than asked. Measured 27 to 30 Dec: 11 runs instead of about 400, one every 7 h in the middle case, 11 h at worst.

## Two keepers beside each other: what they do to each other
- No shared key, file or memory. Each decides from the chain alone, and the program takes a piece of work once: a second copy moves no money twice.
- **Both may pay.** The node stops some copies before they are sent, not all: several of the programs' calls succeed and do nothing when the work is done. Each copy costs its sender the fee. "No failed transaction" does not mean no wasted one.
- **A close that an owner asked for on the chain, with a price limit, can end early** (position unchanged, he asks again). Either (a) a saver's copy of the close in front of its price crank lands after the pool's part was closed, while the pool is past its stop and the limit is not met (run on devnet's program files, 30 Dec; a repeated fill job is refused); or (b) a helper whose view of the price is behind sends its close when the limit is already passed. The page's limit is 10 %. Accepted for devnet (mainnet list, keeper#612 r5). A second helper is one more sender for (b).
- Two helpers (percolator-oracle-keeper#663, real programs, 40 closes without a limit asked at once, five stages): at 120 requests a minute one filled all in 106 to 127 slots, two in 61 to 101, with 1 to 3 duplicates failing on the chain per 40. At 60 a minute one left 9 to 18 of the 40 unfilled, two left 0 to 10. One of two switched off: the other filled all 40 in 141 slots. A wish lives 150 slots here.
- AWS and the Mac have their own addresses, so the limits of free nodes do not add up.
- **The keyed node is shared** by the AWS saver, outsider and now the helper (up to 120 requests a minute more, at most about 5 million a month). **Look at the Helius usage page before step 3, and a day after.** To lower it: `helper_rpc_per_min` (at 60 a helper that is alone misses closes when many are asked at once, see above). Its lists can miss accounts; the keeper keeps what it has seen, so a miss delays.

## The alarm
`KEEPER-QUIET` when a keeper has had no successful transaction of its own for 10 min (saver) or 30 min (helper) while the other of its kind had one within half that time; or for 40 min / 2 h when the other has none either. A stranger's transfer to it and its failed ones do not count. E-mails `percolator-devnet-saver-quiet` and `-helper-quiet`, each also when all is well again.
- **One e-mail, not repeated.** While an alarm stands, a second keeper of the same kind going quiet sends nothing new: after any such mail look with `keeper-ages.mjs`.
- Who is watched: the ones named in `quiet_keepers`, plus the AWS saver and helper while they sign.
- AWS all gone: the existing `-down` alarm, and step 7. Mac all gone: this alarm (within about 15 min).
- A dry keeper, a test devnet with nothing to do for 40 min, or a flood of transfers to a keeper's address can raise it with nothing broken. Look with `keeper-ages.mjs`.

## Known and not repaired here (keeper code, the same on the Mac today)
- A helper's round that asks more than 60 things at 120 a minute waits over a minute; its worker is then taken for stuck, begins anew with the next node and forgets what it knew. On AWS the next node is a free one that refuses lists: blind for a minute. The Mac's helper log shows 32 such restarts on 28 Dec and one since (causes not told apart).
- A node that stands still is not told from a live one by the clock, and the supervisor's stuck check can not fire (the keeper restarts the worker first). The quiet alarm and the outsider are what notice.
- A low balance that is not yet critical raises no AWS alarm.

## The drill: switch one off
Do it at a quiet hour, one at a time, with `node aws/watch/keeper-ages.mjs --every 30` open. Write down the times.

**A. The Mac's saver stands still** (the power-cut direction; nothing is changed, only paused):
```
PID=$(launchctl print gui/$(id -u)/com.percolator.livetest-saver | awk '/^\tpid =/{print $3}'); echo "$PID"
kill -STOP "$PID"      # back:  kill -CONT "$PID"
```
Pass, all of: the AWS saver's age stays under 60 s; prices and marks on the test site keep moving; the `saver-quiet` e-mail arrives within 17 min; after `kill -CONT` an OK e-mail within 10 min. If a mark stops or a pool passes its stop: `kill -CONT` at once. The Mac's own watch will also complain; that is right. If a watch on the Mac restarts the job itself, the age jumps back early: note it and repeat with that watch paused.

**B. The Mac's helper:** the same with `com.percolator.livetest-helper`, 35 min. Open a seat first and ask for a close on the chain: it must fill.

**C. The AWS saver:** set `run = false`, apply; this also stops the AWS indexer and limit store, so first point the site back to the Mac's (`LAUNCH-SHEET` 3b) and do it off hours. Pass: the Mac saver goes on; step 7 names the AWS saver. Back: `run = true`, apply.

**D. The whole Mac, only after step 0:** stop the Mac's robots, saver and helper together for 30 min. Pass: prices from the seats, marks from the AWS saver, a close asked on the chain filled by the AWS helper.

## Cost
| Item | a month |
|---|---|
| AWS: the helper runs in the task that is there (0.5 vCPU, 2 GB) | no change (about 58 USD for main task, two seats, rest: `RUNBOOK.md`) |
| AWS: two alarms and two log metrics more | 0, inside the free 10 alarms and 10 metrics (9 alarms in this stack then) |
| Node credits for the second helper | at most about 5 million requests; the plan's allowance, not new money, unless it runs out |
| Devnet SOL | AWS saver 0.095 SOL a day (measured), a helper about 0.05 (the Mac's, measured): free devnet SOL |

If the memory alarm (85 %) fires with the helper on, `memory = 3072` is about 3 USD a month more: ask first.

## Way back, all of it
`step.py back` once for each step, newest first. In a hurry: `helper = false` and `quiet_keepers = ""` in `devnet.tfvars`, plan, apply. The Mac's keepers are not touched by any of this. Signing AWS saver: "Stop signing" in `RUNBOOK.md`.
