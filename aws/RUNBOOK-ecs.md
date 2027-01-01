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
- Exit 0 done, 2 refused and nothing changed, 3 something changed and a check failed: read the text, then `ecs.py look`.
- Each change writes the definition of before to `aws/devnet/.ecs-journal.jsonl` (git-ignored, no secrets).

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

Way back: `ecs.py indexer-back`, from the checkout that did the step (it reads that journal). It goes to the image and the copy of before the LAST `indexer-new`, both, also when that step failed or was cut off; typed twice it stays there, and never goes a release further. Other settings stay as they are. A `main-image`, or a second `indexer-new` with the same copy, done in between is undone with it. The old indexer reads on from where it stopped; the minutes of prices that only the new copy saw are not in the old one.

When it says that another checkout did a step: run it there. To go further back, `indexer-new` with that older image and its own copy `lean-<8 hex>.sqlite`. By hand: each line of `aws/devnet/.ecs-journal.jsonl` names in `before` the main task's definition before that step, image and copy together; `aws ecs update-service --cluster percolator-devnet --service percolator-devnet-one --task-definition <that one>` starts it, without what was set since.

## The database copy's settings (`devnet/config/litestream.yml.tftpl`)
`main.tf` and `ecs.py` fill this one file. `main-image` and `indexer-new` put this checkout's text into the main task, in the same new definition as the image. Until one of them ran, `file-check` says that the file has other settings for the same database copy.

Way back: change the values in the file (for those of before: no `monitor-interval`, no `levels`, no `l0-retention-check-interval`) and run `ecs.py main-image` with the digest that runs (about 5 minutes without the main task's indexer and limit store). Do not take the commit back for this: `ecs.py` would no longer carry the file, and would say that the task is so already. `indexer-back` keeps the settings.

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
