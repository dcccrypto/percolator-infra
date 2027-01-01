# When something fails (devnet, since 31 Dec 2026)
Prices and orders each need two of three. Key 0 is on the Mac, key 1 on AWS seat a, key 2 on seat b; each has a price robot and an order server (1, 2, 3).
**One key never signs in two places.** The steps keep to that; by hand you have to.

Look first, on the Mac, in the checkout that the steps run from: `E=aws/scripts/ecs.py ; $E look`. It changes nothing.
Exit of a step: 0 done, 2 refused and nothing changed, 3 something changed: read its text, then look again.

| what fails | what users notice | what to do |
|---|---|---|
| one seat | nothing | wait 10 minutes, ECS starts it again. Then "A seat" |
| the Mac | nothing | "The Mac". No spare until it is back |
| the AWS login | nothing: what runs goes on | "The AWS login". No step works until then |
| two of the three | no new prices, or no order fills | bring back the one that is quickest: the Mac's jobs, else a seat |

## A seat
1. `$E look`: does its key post, does its server trade? A new task needs 2 to 4 minutes.
2. Still away after 10 minutes: the Mac takes over. `$E servers-back a`, wait until look says that key 1 posts, then `$E robot-back a`. Seat b: `b` and key 2. If the seat does not start at all, there is nothing to wait for: `robot-back` as soon as `servers-back` has ended. Each then ends with exit 3 after about 12 minutes, because the seat does not come up; the Mac's job of that step runs long before.
3. When the seat is well again (`$E robot-check a` says GOOD): `$E robot-live a`, then `$E servers-live a`. One seat after the other.

The Mac's order server keeps its name `devnet-price-2` (3) by itself after `servers-back`. The ways back were rehearsed, not yet used on the real AWS.

## The Mac
Seats a and b go on alone. While it is off, one more failure stops trading, so do not change a seat.
1. Start the Mac and sign in to its user; the jobs start by themselves. The robots and servers of keys 1 and 2 stay off: they are disabled here.
2. `$E look`: key 0 posts, server 1 trades. If not: `WORD=yes ~/leanmig/lanes/aws-move-1231/draft/mac-off.sh on` starts all of them and leaves alone what is on AWS.
3. Off for more than some weeks: only the Mac refills the wallets. The first to run low are price keys 1 and 2 (about 70 days from 31 Dec). The outside watch on GitHub warns.

Not `stop-all.sh start` of live-test-1225 while the seats sign: it asks for all three robots and servers of the Mac, keys 1 and 2 too.

## The AWS login
Seen as `cannot get a fresh login` or `ExpiredToken`.
1. `aws login --profile percolator` on the Mac, by whoever has the login. Then the same step again: each can be run twice.
2. If a step was cut off in the middle: `$E look`, then the same step again, or its way back.
3. **No login, and one seat is away:** do nothing by hand. The other two work and nobody notices.
4. **No login, and two of the three are away:** the Mac may take a seat's key only when that seat can not start again. ECS starts it at any time, and nobody would see it without the login. So first, in the AWS console in a browser: ECS, London, cluster `percolator-devnet`, service `percolator-devnet-seat-a` (`-b`), desired tasks 0, and wait until it shows no task. Then on the Mac (seat a is `1`, seat b is `2`):
```
N=1 ; U=gui/$(id -u) ; A=~/Library/LaunchAgents
for J in com.percolator.pushfeed2-p$N com.percolator.livetest-orders$N ; do launchctl enable $U/$J ; launchctl bootstrap $U $A/$J.plist ; done
echo "$(cat ~/.config/percolator-cloudflare/devnet-launch-mac.id).cfargotunnel.com"
```
   In Cloudflare, DNS: point the CNAME `devnet-price-2` (seat b: `devnet-price-3`) to the printed name, proxied. About a minute.
   When the login works again: `$E servers-back`, then `$E robot-back` for that seat. The first ends with exit 3 here ("seat is NOT started", because its robot would still sign); the second finishes, and the seat comes up dry.
   **No console either:** leave it, trading waits. Ask Khubair; starting the Mac's jobs then can let one key sign twice.

## Stop everything
**The pause on the chain** needs no AWS login and none of the Mac's robots or order servers: the price feeds are paused, so no new position is opened, whoever posts. It does need the Mac: its key files, and its local gateway (job `com.percolator.lean-rpcgw-devnet`, port 8821), which `stop-all.sh` leaves running.
```
P=~/leanmig/lanes/launch-runbook-1225/bin/pause.mjs
node $P off --all          # simulates: reads no key, sends nothing
node $P off --all --send   # pauses
node $P status             # each market: PAUSED or running
node $P on --all --send    # undo
```
While it lasts nothing closes at a price either. To stop only openings, in one market: `node $P cap0 --market M --send`; the price goes on and closing works, but raising the cap again takes at least a day.
Not for long: a market without a price for 4,500 slots (about 18 minutes) may be wound down by anybody. `--all` is every market in the Mac's price servers' list.

**Stop the machines:**
`$E stop`, and `WORD=yes ~/leanmig/lanes/live-test-1225/scripts/stop-all.sh stop`. Without the AWS login only the second works, and the seats go on trading (or console, as above, both seats to 0). The keepers go on in both cases.
Again: `$E start` for the seats, `WORD=yes ~/leanmig/lanes/aws-move-1231/draft/mac-off.sh on` for the Mac. About 4 minutes until orders fill.

## Amazon announces maintenance (retirement) of a task
AWS tells the account beforehand, with a date (mail, Health Dashboard). Restart the task yourself before that date, one at a time. This registers no new definition, so nothing changes for tofu or `devnet.tfvars`. Needs the AWS login.
1. `$E look`: all three keys `posts`, all three order servers `trades`. If not, repair that first.
2. Seat a:
```
aws ecs update-service --cluster percolator-devnet --service percolator-devnet-seat-a --force-new-deployment --region eu-west-2 --profile percolator
```
3. `$E look` until it says `key 1: posts` and `order server 2: trades` with `hears 2 of 2` (2 to 4 minutes). Not after 10 minutes: "A seat", and leave seat b alone.
4. Only then seat b: the same command with `percolator-devnet-seat-b`; look for `key 2` and `order server 3`.
5. The main task, if it is named too: first `node aws/watch/keeper-ages.mjs`, `saver mac` and `helper mac` both under 120 s (`RUNBOOK-ecs.md`, part C), then the same command with `percolator-devnet-one`. About 5 minutes without its indexer and limit store.

Not yet tried on the real AWS.

## tofu
Held since 31 Dec: every plan and apply is refused. The hold does not stop `tofu destroy`. `prevent_destroy` on the seats' disks and the database bucket refuses a destroy plan of the whole stack, in a checkout that has these lines; one that leaves those out (`-target`, `-exclude`) is not covered and can stop what runs. `RUNBOOK-ecs.md`, "When EC2 answers again".
