# Two keepers in two homes (devnet)

For the operator, after the launch. All steps run from the checkout that applies (`local.auto.tfvars`, tofu backend). Devnet only.

## What runs where (read from `devnet.tfvars` and the public chain, 30 Dec 2026 05:22Z)
| Duty | Mac | AWS | If the Mac loses power |
|---|---|---|---|
| saver (marks, seats under their line, a pool past its stop) | signs, key `HzXi7byo` | **already signs**, key `BcHFvpdh`, since 29 Dec 10:07Z | covered, **but only while there is a price** |
| prices (2 of 3 price keys must post) | all three robots | both seats run **dry** | **no price: the saver can do nothing** |
| fills (2 of 3 price servers) | server 1, 2, 3 | both seats run **dry** | no fills |
| helper (first prices, empty markets, owners' closes on the chain, ended markets, fees) | signs, key `4ztqXPi1` | **none** | closes asked on the chain are not filled |

So the second keeper that signs with its own key exists; what a power cut still takes away is the price, the fills and the helper.

## What this change adds (all off until a step turns it on; merging it plans nothing)
- A helper in the main task beside the saver: own key (parameter `helper-keypair`), own Linux user, dry first.
- `quiet_keepers`: the task asks the chain who has signed lately and says `KEEPER-QUIET` for one that stopped; an alarm of its own.
- The outside watch asks the same of the three keepers; `keeper-ages.mjs` prints their ages for a drill.

## Order of steps
Each `step.py` command applies only what it names, checks the logs, and has `step.py back`. Commit `devnet.tfvars` after each.

| # | Do | See | Way back |
|---|---|---|---|
| 0 | Price seats: `step.py price-live a`, then `b` (existing commands). Later, for fills: `orders-live` (existing; it moves that server off the Mac) | `PFP LAND` lines | `back` |
| 1 | Merge; take the digest of the `images` run; `step.py keeper-image sha256:<d>` | saver and outsider report. Indexer and limit store away about 5 min: **not in a busy hour** | `back` |
| 2 | `umask 077; D=$(mktemp -d); node aws/scripts/new-keys.mjs "$D" helper-keypair; aws/scripts/put-secrets.sh "$D"`; keep the printed address; `rm -rf "$D"`; send it 5 devnet SOL | `stored: /percolator-devnet/helper-keypair` | delete the parameter |
| 3 | `step.py helper-on <address>` | `"keeper":"helper","mode":"dry"`, no ALERT. Watch 30 min | `back` |
| 4 | `step.py helper-live` | `"mode":"live"`; `keeper-ages.mjs` and the chain show the address signing | `back` |
| 5 | `step.py quiet-watch saver:mac=HzXi7byo6QtTGPcf4bHCb6qaP5GiVfm5sanKxCcRf912 helper:mac=4ztqXPi1cURA2EoK7LJpjE88m236kxynLDvkRxRXGjcU` (check first that these are still the Mac's keys) | no `KEEPER-QUIET` line for 30 min | `back` |
| 6 | PR: add `helper:aws=<address>` to `keepers` in `aws/watch/outside-watch.json`, and a `wallets` line for it | `node aws/watch/keeper-ages.mjs` shows four | revert |
| 7 | On the Mac, run `node aws/watch/outside-watch.mjs` every 10 min from the Mac's own watch, to its phone channel | it names a stopped AWS keeper | take the job out |

Step 7 matters: GitHub runs the scheduled outside watch far less often than asked. Measured 27 to 30 Dec: 11 runs instead of about 400, one every 7 h in the middle case, 11 h at worst.

## Two keepers do not hinder each other: why, and what is left
- Nothing is shared: no key, no node list, no file, no memory. A keeper decides from the chain alone, and the program takes a piece of work once.
- The node usually refuses a duplicate before it is sent; one that lands changes nothing or fails. It costs its fee, not money. On the chain, 30 Dec: the newest 1,000 transactions of each saver had no failed one.
- Two savers were tried on the real programs before (keeper#612, `COPIES`). Two helpers (percolator-oracle-keeper#663, real programs, 40 closes asked at once, five stages): at 120 requests a minute one filled all in 106 to 127 slots, two in 61 to 101, with 1 to 3 duplicates failing on the chain per 40. At 60 a minute one left 9 to 18 of the 40 unfilled, two left 0 to 10. One of two switched off: the other filled all 40 in 141 slots. A wish lives 150 slots here.
- Both may ask a free node from the same service. AWS and the Mac have their own addresses, so their limits do not add up.
- The one shared thing is the **credit allowance of the keyed node**: the AWS helper asks through the task's gateway, up to 120 requests a minute, at most about 5 million a month. **Look at the Helius usage page before step 3, and a day after.** To lower it: `helper_rpc_per_min` (at 60 a helper that is alone misses closes when many are asked at once, see above).

## The alarm
`KEEPER-QUIET` when a keeper has signed nothing for 10 min (saver) or 30 min (helper) while the other of its kind signed within half that time; or for 40 min / 2 h when the other does not sign either. E-mail `percolator-devnet-keeper-quiet`, and one when it is well again.
- Who is watched: the ones named in `quiet_keepers`, plus the AWS saver and helper while they sign.
- AWS all gone: the existing `-down` alarm, and step 7. Mac all gone: this alarm (within about 15 min).
- A transfer **to** a keeper's address counts as a sign of life: after funding one, look again 30 min later.
- A dry keeper, or a test devnet with nothing to do for 40 min, can raise it with nothing broken. Look with `keeper-ages.mjs`.

## The drill: switch one off
Do it at a quiet hour, one at a time, with `node aws/watch/keeper-ages.mjs --every 30` open. Write down the times.

**A. The Mac's saver stands still** (the power-cut direction; nothing is changed, only paused):
```
PID=$(launchctl print gui/$(id -u)/com.percolator.livetest-saver | awk '/^\tpid =/{print $3}'); echo "$PID"
kill -STOP "$PID"      # back:  kill -CONT "$PID"
```
Pass, all of: the AWS saver's age stays under 60 s; prices and marks on the test site keep moving; the `keeper-quiet` e-mail arrives within 17 min; after `kill -CONT` an OK e-mail within 10 min. If a mark stops or a pool passes its stop: `kill -CONT` at once. The Mac's own watch will also complain; that is right. If a watch on the Mac restarts the job itself, the age jumps back early: note it and repeat with that watch paused.

**B. The Mac's helper:** the same with `com.percolator.livetest-helper`, 35 min. Open a seat first and ask for a close on the chain: it must fill.

**C. The AWS saver:** set `run = false`, apply; this also stops the AWS indexer and limit store, so first point the site back to the Mac's (`LAUNCH-SHEET` 3b) and do it off hours. Pass: the Mac saver goes on; step 7 names the AWS saver. Back: `run = true`, apply.

**D. The whole Mac, only after step 0:** stop the Mac's robots, saver and helper together for 30 min. Pass: prices from the seats, marks from the AWS saver, a close asked on the chain filled by the AWS helper.

## Cost
| Item | a month |
|---|---|
| AWS: the helper runs in the task that is there (0.5 vCPU, 2 GB) | no change (about 58 USD for main task, two seats, rest: `RUNBOOK.md`) |
| AWS: one alarm and one log metric more | 0, inside the free 10 alarms and 10 metrics (8 alarms in this stack then) |
| Node credits for the second helper | at most about 5 million requests; the plan's allowance, not new money, unless it runs out |
| Devnet SOL | AWS saver 0.095 SOL a day (measured), a helper about 0.05 (the Mac's, measured): free devnet SOL |

If the memory alarm (85 %) fires with the helper on, `memory = 3072` is about 3 USD a month more: ask first.

## Way back, all of it
`step.py back` once for each step, newest first. In a hurry: `helper = false` and `quiet_keepers = ""` in `devnet.tfvars`, plan, apply. The Mac's keepers are not touched by any of this. Signing AWS saver: "Stop signing" in `RUNBOOK.md`.
