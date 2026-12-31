# Steps by ECS alone (`aws/scripts/ecs.py`)
For a time in which the account's EC2 calls fail (30 Dec 2026, AuthFailure in eu-west-2): no tofu plan can run, because it reads the VPC. A new task definition and an update of the service need neither. Devnet only.

## What can and can not be done so
| can | can not |
|---|---|
| another image, other settings, a secret more or less for the main task and the two seats | a third seat (security group), another network or disk |
| one line more in the main task's start role (`helper-allow`: IAM, not EC2) | alarms and log filters: they need no EC2 either, but only tofu makes them, so they wait |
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

## When EC2 answers again
tofu's state still names the old task definitions. **Before any other `step.py` or `apply`:**
1. `ecs.py look`; write what runs into `devnet.tfvars` (image and CPU of each seat, `live` and `orders_live` of each seat: its default is false, and an apply without it makes both AWS order servers dry while the Mac's are off, so nothing is filled, main image, `helper`, `helper_pubkey`, `helper_live`) by PR. `helper*` exist in tofu only once #69 is merged.
2. `tofu plan`, nothing else. Expected: new task definitions for the services that were changed here, and the role policy, all with the content that already runs. If a setting differs from what runs, correct the file first.
3. Applying that starts each changed task once more: one seat at a time, a price key is away for the length of a restart, the main task for about 5 minutes. A seat must not be applied with `live = false` while its robot is off on the Mac.
Not tried: no plan has been possible since the first of these steps.
