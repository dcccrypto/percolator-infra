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
- The settings a seat falls back to are the dry ones: `robot-back` puts them in while no task runs.
- `robot-back` works from every state, also after `stop`.
- Exit 0 done, 2 refused and nothing changed, 3 a step failed, and something may have changed: read the text, then `ecs.py look`.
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
1. Fill the new file and seed the copy as in `RUNBOOK.md` ("A new indexer that can not read the old database", steps 1 to 3). `seed-indexer.py` needs no EC2. It takes no lock: one at a time.
2. At once: `ecs.py indexer-new sha256:<d> lean-<8 hex>.sqlite`. Refused, and nothing changed: the image's indexer is not the head in the name, the bucket holds nothing under it, or the last run of the seed in this checkout did not find it whole. A task that does not come up is replaced by the one of before (exit 3). If AWS can not be reached at that moment, the text says that it is not known: `ecs.py look` names the image and history that the main task is set to, and how many run. About 5 minutes without the main task's indexer and limit store.
3. `devnet.tfvars` by PR: `image` and `indexer_copy`. Until then `file-check` says that the file is not what runs.

Way back: `ecs.py indexer-back`, from the checkout that did the step (it reads that journal). It undoes that checkout's LAST `indexer-new` and nothing else: only while the main task runs exactly the image and the copy that this step brought, and then to the image and the copy of before it, both. In every other state it changes nothing, says what runs, and ends with 2: after a step that fell back by itself or typed a second time ("It is back already", said after a look at ECS and the log; exit 3 if it is not seen to work), while a `main-image` since has it on another image, or when another checkout brought another pair. A step of another checkout to the very same pair it can not tell from its own: it then goes to its own pair of before. Other settings (a helper, a key, new program hashes) stay as they are. The old indexer reads on from where it stopped; the minutes of prices that only the new copy saw are not in the old one. After two images with one indexer, or a `main-image` since, the task still reads the newer copy: `indexer-back` (after two images: typed once more) then says the whole `indexer-new` that leads to the image and copy of before it, if this journal has that step. That image also holds the savers of then.

To an older pair: `indexer-new` with that image and its own copy `lean-<8 hex>.sqlite`. Or by hand: each line of `aws/devnet/.ecs-journal.jsonl` with `"seat": "main"` (and no other line) names in `before` the main task's definition before that step, image and copy together; `update-service` of `percolator-devnet-one` with that `--task-definition` starts it, without what was set since.

A seed whose upload came back empty or with other rows is refused for good under that name in that checkout: `seed-indexer.py` refuses it again, also when the name was emptied. A copy that `indexer-new` had brought into use and that the way back left again is not used up: the seed says `HAS RUN` and when its prices end, and `indexer-new` with it goes on from there; the charts lack the minutes between. The name is the indexer's head, so the next try is an image with a newer head.

## When EC2 answers again
tofu's state is from before these steps. `devnet.tfvars` says what runs since 31 Dec, and `hold.tf` refuses every plan and apply, and every step of `step.py`, until somebody gives the word `ecs-1231`. Never apply settings older than what runs (`percolator-ops` (private), `runbooks/infra/RUNBOOK-failures.md`).
1. `ecs.py file-check`: is `devnet.tfvars` what runs? It changes nothing and needs no EC2. If it says no: correct the file by PR first.
2. A full plan, **to read only** (no `-out`, so there is nothing of it to apply). From the repo root, on main:
   `tofu -chdir=aws/devnet plan -var-file=devnet.tfvars -var plan_read=ecs-1231`. It fails as long as EC2 does not answer.
3. Read it all. Expected:
   - three task definitions replaced by ones with the content that already runs, and their three services updated;
   - `helper_ready` created;
   - what waited: the words of the seats' log filters and `KEEPER_KEYS` of the main task, if `file-check` named it;
   - `aws_iam_role_policy.exec` only if it adds nothing but `helper-keypair` (`helper-allow` put that line there by hand).

   Anything of the network, the disks, the keys or a bucket: do not apply. `LIVE`, `ORDERS`, `HELPER_LIVE`, an image or a cpu that differs from `ecs.py look`: do not apply.
4. Apply it in three parts, **one seat at a time**: A, B, C below, each a saved plan with `-target`. Read each by the rules of step 3 and apply that saved plan and no other. Make the next plan only after the look of the part before. tofu warns that targeting is in effect: here that is meant. An apply returns when ECS calls the service steady, which does not say that the robot posts or that the server trades: `look` does.

   From the repo root: `E=aws/scripts/ecs.py`

   **A, seat a** (key 0 and key 2 carry on meanwhile). First `$E look`: all three keys `posts`, all three order servers `trades`.
   ```
   tofu -chdir=aws/devnet plan -var-file=devnet.tfvars -var plan_read=ecs-1231 -target=aws_ecs_service.seat_a -out=a.tfplan
   tofu -chdir=aws/devnet apply a.tfplan
   $E look
   ```
   The plan holds `aws_ecs_service.seat_a[0]` updated and the task definitions `seat["a"]` **and** `seat["b"]` replaced, no other service. (Seat b's definition is only registered here; its task goes on until its service is changed.)
   Go on only when look says `key 1: posts` and `order server 2: trades` with `hears 2 of 2` (2 to 4 minutes; run it again). Not after 10 minutes: stop here, `RUNBOOK-failures.md`, "A seat".

   **B, seat b.**
   ```
   tofu -chdir=aws/devnet plan -var-file=devnet.tfvars -var plan_read=ecs-1231 -target=aws_ecs_service.seat_b -out=b.tfplan
   tofu -chdir=aws/devnet apply b.tfplan
   $E look
   ```
   The plan holds `aws_ecs_service.seat_b[0]` updated and **nothing of seat a** (seat b depends on seat a, so `-target` takes a along; after A there is nothing left to do there). If it names `seat_a`: do not apply.
   Go on only when look says `key 2: posts` and `order server 3: trades` with `hears 2 of 2`.

   **C, the main task and the log filters.** It is away for about 5 minutes, so the Mac's saver and helper have to be at work:
   ```
   node aws/watch/keeper-ages.mjs
   ```
   It prints one line, for example `2027-01-01T12:28:11Z  saver mac 15 s  |  saver aws 7 s  |  helper mac 48 s`. Fresh: `saver mac` and `helper mac` both under 120 s, and no `QUIET` line. Exit 0 alone is not enough: read the two ages. `?` = could not be read, run it again. Older, or `never`: watch with `--every 30` until it has signed anew, and do not go on while it has not.
   ```
   tofu -chdir=aws/devnet plan -var-file=devnet.tfvars -var plan_read=ecs-1231 -target=aws_ecs_service.stack -target=aws_cloudwatch_log_metric_filter.seat -out=c.tfplan
   tofu -chdir=aws/devnet apply c.tfplan
   node aws/watch/keeper-ages.mjs
   ```
   The plan holds the task definition `stack` replaced, `aws_ecs_service.stack` updated, `helper_ready` created, the two seat log filters if their words waited, and `exec` as in step 3. No seat service. After it, `saver aws` signs again.

   **Last, a full plan, which must show no change:** `tofu -chdir=aws/devnet plan -var-file=devnet.tfvars -var plan_read=ecs-1231`.
   If something is left: read it by the rules of step 3. If it touches no seat, save it (`-out=rest.tfplan`), apply that, and plan again until there is no change. A seat goes as in A or B.
5. `ecs.py look` and `ecs.py file-check`, then a PR with `held = ""` and without the hold's `refused_*` runs in `tests/stack.tftest.hcl`. After that `step.py` works again.

Whoever changes something by `ecs.py` before that brings `devnet.tfvars` up to date by PR. Apply only from main.
Not tried: no plan against the real state has been possible since the first of these steps. An offline plan shows the three definitions as ecs.py made them. The targets of A, B and C were tried offline against a made-up state, not against the real one.
