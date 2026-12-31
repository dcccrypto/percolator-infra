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

## When EC2 answers again
tofu's state still names the old task definitions. **Before any other `step.py` or `apply`:**
1. `ecs.py look`; write what runs into `devnet.tfvars` (image of each seat, `live` of each seat, main image, `helper`, `helper_pubkey`, `helper_live`) by PR. `helper*` exist in tofu only once #69 is merged.
2. `tofu plan`, nothing else. Expected: new task definitions for the services that were changed here, and the role policy, all with the content that already runs. If a setting differs from what runs, correct the file first.
3. Applying that starts each changed task once more: one seat at a time, a price key is away for the length of a restart, the main task for about 5 minutes. A seat must not be applied with `live = false` while its robot is off on the Mac.
Not tried: no plan has been possible since the first of these steps.
