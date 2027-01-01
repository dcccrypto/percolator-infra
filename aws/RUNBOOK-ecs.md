# Steps by ECS alone (`aws/scripts/ecs.py`)
For a time in which the account's EC2 calls fail (30 Dec 2026, AuthFailure in eu-west-2): no tofu plan can run, because it reads the VPC. A new task definition and an update of the service need neither. Devnet only.

## What can and can not be done so
| can | can not |
|---|---|
| another image, other settings, a secret more or less for the main task and the two seats | a third seat (security group), another network or disk |
| one line more in the main task's start role (`helper-allow`: IAM, not EC2) | alarms and log filters: they need no EC2 either, but only tofu makes them, so they wait |
| another indexer on its own copy of the database (`indexer-new`, `indexer-back`) | |
| all down and up again (`stop`, `start`) | |

## Rules that the steps keep
- A price key signs in one place. It moves only when the side that had it is seen stopped; ECS starts a seat's new task after the old one is gone (`maximumPercent` 100, looked at in every step).
- A task that does not start is replaced by the last definition that settled. So the settings a seat falls back to are the dry ones: `robot-back` puts them in while no task runs.
- `robot-back` works from every state, also after `stop`.
- Two of three robots and two of three order servers are needed. A step that takes away one that works asks first whether both others work, by their public names, and again right before it does it. One that does not work goes at once. The way back that a step takes by itself asks too: if it may not, the seat stays as it is and the last line is `NEXT: <step>`.
- An order server works when it answers, hears another one, has fresh prices in half of its markets and is past its first 16 slots. A robot works when its posts land: for one of the Mac its count of landed posts has to be seen to grow within the last minute, which takes a step some seconds; for a seat's the last two lines of its log, none older than 3 minutes.
- The start file of a Mac robot is `bash`, `<folder>/pusher-run.sh`, the key's number, and nothing else. Every step that needs that robot looks at it first; `ecs.py look` says when it can not start. `mac-robot` writes it whole.
- Exit 0 done, 2 refused and nothing changed, 3 something changed and a check failed: read the text, then `ecs.py look`.
- Each change writes the definition of before to `aws/devnet/.ecs-journal.jsonl` (git-ignored, no secrets).

## A new image for seats that sign (order servers, robots)
A seat with a signing order server gets no other image: both servers come to the Mac first. The Mac's server has the new file by then, checked by its sha256 (`WITH_THEM`), and the seats may run the servers of this image or of the one before (`SERVERS`): these sign together.

| | forward | way back, from every state |
|---|---|---|
| 1 | `mac-server 2 NEW` ; `mac-server 3 NEW` (names the file only, AWS has the keys) | `mac-server 2 OLD` ; `mac-server 3 OLD` ; `mac-server 1 OLD` |
| 2 | `mac-server 1 NEW` | `servers-back b` |
| 3 | `servers-back b` | `servers-back a` |
| 4 | `servers-back a` | `robot-image <image before>` |
| 5 | `robot-image <new image>` | `robot-live a`, `robot-live b`: says that it signs already, unless its robot had to come to the Mac |
| 6 | `servers-live a` | `servers-live a` |
| 7 | `servers-live b` | `servers-live b` |
| 8 | `mac-robot 1 <folder of the image's robot>` ; `mac-robot 2 <the same>`: the ones that the Mac keeps for these keys | before all else: the same with the folder of before |

**The one rule:** a step that ends with exit 2 or 3 and a last line `NEXT: <step>` wants that step first, then the same step again. If NEXT leads back to a step that was refused already, that one goes with the word `anyway` at its end; nothing is filled, or no market has a price, for that time. A `robot-live` that says "not known yet" wants 12 minutes, not another step. A step that was cut off is typed again. While a seat is down and its settings would sign, its keys stay the seat's: `mac-robot` and `mac-server` then only name the file.
`ecs_ways.py` walks this way back from the states that these steps leave, by that rule alone: nothing sick, one of its `FAULTS`, or a step killed in the middle. From which steps, which were killed after which of their changes, and where each walk ended is counted from the walks' own lines by `ecs_ways_count.py` (the logs of `ecs-steps` in CI as its arguments). `rehearse/servers.py` does it with real images and nothing sick.

## The size of a seat (`seat-size a|b 256|512`)
Measured 31 Dec on an ARM runner of GitHub, one minute a row, server, relay and gateway of one seat together (percolator-lean `rw/aws-size`, run 52889806161). An order costs a seat about 20 ms of CPU. The robot and its feed are not in the rows; they take about 0.05 vCPU more (CloudWatch, 30 Dec: a dry seat 0.07 on average).

| orders a second, open accounts | CPU a seat used | orders not filled |
|---|---|---|
| none, 150 | 0.02 to 0.03 | - |
| 8, 150 | 0.16 to 0.24 | 0 of 965 (two rows) |
| 8, 2,000 | 0.23 to 0.29 | 0 of 499 |
| 20, 2,000 | 0.42 to 0.47 | 0 of 1,185 |
| 8, 150, held at 0.16 | all of it | 460 of 504 |
| 8, 2,000, held at 0.20 | all of it | 285 of 473 |
| 8, 2,000, held at 0.41 | 0.20 to 0.23 | 0 of 479 |

So 0.25 vCPU does not carry 8 orders a second: with the robot about 0.20 is left for them. 0.5 does. A seat short of CPU does not get slow, it loses most orders. Both seats at 0.5 vCPU and 2 GB: about 72 USD a month in all, 58 with 0.25. Not measured: a Fargate core against a runner's, and orders beyond 20 a second.

## Another indexer (`indexer-new sha256:.. lean-<8 hex>.sqlite`, `indexer-back`)
One new definition of the main task holds both: the image, and the copy's name in the settings of the database copy. The indexer is never seen on the other's file.
1. Fill the new file and seed the copy as in `RUNBOOK.md` ("A new indexer that can not read the old database", steps 1 to 3). `seed-indexer.py` needs S3 only.
2. At once: `ecs.py indexer-new sha256:<d> lean-<8 hex>.sqlite`. Refused, and nothing changed: the image's indexer is not the head in the name, or the bucket holds nothing under it. A task that does not come up is replaced by the one of before (exit 3). If AWS can not be reached at that moment, the text says that it is not known: `ecs.py look` names the main task's image and history. About 5 minutes without the main task's indexer and limit store.
3. `devnet.tfvars` by PR: `image` and `indexer_copy`. Until then `file-check` says that the file is not what runs.

Way back: `ecs.py indexer-back`, from the checkout that did the step (it reads that journal). It undoes that checkout's LAST `indexer-new` and nothing else: only while the main task runs exactly the image and the copy that this step brought, and then to the image and the copy of before it, both. In every other state it changes nothing, says what runs, and ends with 2: after a step that fell back by itself (it is on the pair of before already), typed a second time, after a `main-image` since, or when another checkout did the last step. Other settings (a helper, a key) stay as they are. The old indexer reads on from where it stopped; the minutes of prices that only the new copy saw are not in the old one. After two images with one indexer that pair may still read the copy that the first of them brought: the text then also says the `indexer-new` that leads to the image and copy of before it.

To an older pair: `indexer-new` with that image and its own copy `lean-<8 hex>.sqlite`. Or by hand: each line of `aws/devnet/.ecs-journal.jsonl` names in `before` the main task's definition before that step, image and copy together; `update-service` of `percolator-devnet-one` with that `--task-definition` starts it, without what was set since.

A seed whose upload came back wrong is refused for good under that name: `seed-indexer.py` refuses it again, also when the name was emptied. A copy that `indexer-new` had brought into use and that the way back left again is not used up: the seed says `HAS RUN`, and `indexer-new` with it goes on from there. The name is the indexer's head, so the next try is an image with a newer head.

## When EC2 answers again
tofu's state is from before these steps. `devnet.tfvars` says what runs since 31 Dec, and `hold.tf` refuses every plan and apply, and every step of `step.py`, until somebody gives the word `ecs-1231`. An apply of older settings would make both seats dry while the Mac's copies are off: no prices, no fills.
1. `ecs.py file-check`: is `devnet.tfvars` what runs? It changes nothing and needs no EC2. If it says no: correct the file by PR first.
2. In `aws/devnet`, on main: `tofu plan -var-file=devnet.tfvars -var plan_read=ecs-1231 -out=read.tfplan`. It fails as long as EC2 does not answer.
3. Read it all. Expected:
   - three task definitions replaced by ones with the content that already runs, and their three services updated;
   - `helper_ready` created;
   - what waited: the words of the seats' log filters and `KEEPER_KEYS` of the main task, if `file-check` named it.

   Anything of the network, the disks, the keys or a bucket: do not apply. `LIVE`, `ORDERS`, `HELPER_LIVE`, an image or a cpu that differs from `ecs.py look`: do not apply.
4. `tofu apply read.tfplan`, that saved plan and no other. Seat a starts anew, then seat b: each key is away for some minutes and the other two work, so key 0 on the Mac has to work. The main task is away for about 5 minutes.
5. `ecs.py look` and `ecs.py file-check`, then a PR with `held = ""` and without the hold's `refused_*` runs in `tests/stack.tftest.hcl`. After that `step.py` works again.

Whoever changes something by `ecs.py` before that brings `devnet.tfvars` up to date by PR. The hold is in the code: a checkout older than it does not refuse, so apply only from main.
Not tried: no plan against the real state has been possible since the first of these steps. An offline plan shows the three definitions as ecs.py made them.
