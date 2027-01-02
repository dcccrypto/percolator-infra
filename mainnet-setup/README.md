# Mainnet set-up: six programs, every role, one SOL market

One command makes all of it, and can be stopped anywhere and started again. **It does nothing on mainnet without an approval file that the owner wrote.** No such file is in this repository, and no script here makes one.

## What it does, in this order
1. **Six programs.** Uploads each file of `programs/` (percolator-lean `77e8b390`, hashes in `programs.json`), compares every byte, deploys. Then reads all six back from **two nodes**.
2. **The roots.** Relay, price program, closed USDC exchange, launcher. Registrar, price admin, guardian and owner can never be changed later, so their first transaction already names the multisigs.
3. **The programs' own upgrade key goes to the upgrade multisig**, before any money comes in. The roots have to be signed with this key, so it can not go earlier.
4. **The price.** The signers approve the three price keys and the SOL price. The robots start; it goes on when all three post, two agree, and the price is inside the plan's limits.
5. **All that is left to sign, at once:** the market with its loss buffer (50 USDC), the pool (130), our own seat (20) with the cap for now, and the set-up key's leaving. The signers come once for these four.
6. **The market.** Only when all four are signed and the cap still fits the price. From here nobody is waited for: it takes about a minute.
7. **Everything is read back** from both nodes, also every field that can never be changed. A row is right only if it reads exactly what the plan says; on the first day money may be more, not less; later what trading and time change is shown as "moved", within limits. `SHEET.md` lists every address, role and check (`sheet.json`: the same for the settings of app and robots).

## Before the day
- Three Squads multisigs with the same three signers: **upgrade** 2 of 3, waits 24 h; **admin** 2 of 3, no wait; **guardian** 1 of 3, no wait. Every signer may propose, vote and execute; nobody can change them alone (no config authority).
- **Each has signed one small transaction from its first vault.** The script refuses a multisig that has never signed. For the upgrade multisig that takes a day.
- No spending limit in any of the three, and nothing signed that still waits: signed by all, half signed, or a batch that is half done. Each lets one person act later with fewer signatures than planned; the script refuses it.
- A new key for the set-up. It stands in the admin multisig with the rights to propose and to execute, **without a vote**. It belongs in nothing else.
- The robots that bring the price to the market (keeper) ready to start with the addresses of `sheet.json`. **A market that hears no price for about an hour can be ended by anybody, for good.**
- Two node providers. Both have to answer `getProgramAccounts` for Squads (that is where spending limits are seen) and to give 100 accounts at a time; some free ones do neither. Three price keys and two pause keys, in their own homes; only their addresses come here.
- `settings.json` from `settings.mainnet.example.json`.
- **The price robots** (percolator-oracle-keeper, `src/lean/solprice`): unit and rule of the price are not typed here. `new` takes them out of the robots' own settings file, asks the robots' own program (`clients/sol-robot.mjs`, built from the commit in `clients/ROBOT.json`) whether they would run on this price set, and writes `robots.settings.json`. All three robots get that file as it is. Another file than their example: `--robots FILE`.
- **The spread** of the pool can never be changed, and how large it has to be hangs on how late our price is. So first measure for at least 24 hours (48 are planned) how many seconds the robots' price runs behind the exchanges, and write it into `priceLag`. Up to 4 s: `spreadBps` 100 or more. Above 4 s: 200 or more. Above 10 s: the script refuses. No number, no plan. Where: the three robots on a **local chain** with the real exchanges (a set-up as in the rehearsal, no `hosts` in the robots' `home.json`). Not on mainnet, not even dry: the robots start only when the price set is on the chain, and that is made by this set-up. Not on devnet: the robot refuses it.

```
npm ci
node setup.mjs new  --settings settings.json --state ~/setup       # fresh keys, the plan, the robots' settings. Prints the plan's hash
node setup.mjs cost --state ~/setup --node URL1 --node URL2        # what it costs
node setup.mjs run  --state ~/setup --node URL1 --node URL2 --key setup-key.json --approval approval.json
node setup.mjs look --state ~/setup --node URL1 --node URL2 --plan HASH    # each signer, on their own computer, before signing
node setup.mjs verify --state ~/setup --node URL1 --node URL2      # any time after: are code, keys and limits still so? (what traders and time move is shown as "moved")
```
`~/setup` holds the keys of the fresh addresses. Keep it private until the programs are deployed: whoever knows an address before can pay to it and spoil it (then: `new` again; what is already deployed can be closed for its rent).

**For a signer:** a copy of this folder and of `plan.json`, your own two nodes, and the plan's hash **from the approval, not from the computer that runs the set-up**. `look` first checks code, upgrade key, multisigs and permanent roles, then names each open proposal. Sign only what it calls `IS`. **Approve only, never press execute:** the script does that, in the right order.

## The approval
A file by the owner of the project, for one plan, one chain and **one day** (UTC), looked at before every transaction. Another day needs a new one; what was signed stays signed. The script counts what it spent from the chain, over all runs together, and stops before it would go over `costSol`. `cost` prints a number to use, with a tenth more for restarts.

| field | what |
|---|---|
| `approves` | `percolator set-up` |
| `by` | who says so |
| `chain` | the chain's genesis hash |
| `plan` | the hash that `new` printed |
| `date` | YYYY-MM-DD |
| `costSol`, `costUsdc` | the most it may cost, numbers |

## When it stops
| it says | do |
|---|---|
| `WAITING` (exit 75) | signers, robots or money are missing. Do that, run the same command again |
| `REFUSED (used-name)` | an address is taken. New state folder, `new`, a new approval |
| `REFUSED (too-little-sol)` | it names what is missing. Send it, run again |
| `REFUSED (nodes-differ)` | one node is wrong. **Do not go on** before you know which |
| `REFUSED (wrong-root)` | a role or a number that stays for ever is not the plan's. Send nothing more, sign nothing more |
| `REFUSED (signed-waiting)`, `(spending-limit)` | something in a multisig lets one person act with fewer signatures than planned: it is signed, half signed or half done. The signers execute, reject or cancel it, then run again |
| `REFUSED (no-helper)` | the set-up key is not in the admin multisig, for example because a signer executed its leaving too early. The signers add it again (propose and execute, no vote), run again, sign that one proposal once more |
| `REFUSED (robots-refuse)` | the price robots would not run on this price set, or their file is for another one. The text is the robots' own |
| `REFUSED (no-measurement)`, `(spread-too-small)`, `(price-too-late)` | see "The spread" above |
| `REFUSED (cap-lowered)` | somebody lowered the price's cap before the market was made. The admin multisig raises it again, which waits a day |
| `REFUSED (no-history)` | neither node keeps the set-up key's old transactions. Take one that does |
| `REFUSED (node-cannot)` | it names the node that does not answer `getProgramAccounts`. Take another provider in its place |
| `REFUSED (market-ended)` | the market heard no price for an hour. The buffer comes back through the admin multisig; new plan |
| `REFUSED (signers-said-no)` | find out why; `--again NAME` asks once more |
| `STOPPED`, killed, crashed, lost the network | run the same command again |

Stopped for good before the hand-over: the programs still belong to the set-up key and can be closed for their rent.

## Good to know
- **The launcher wants an oracle adapter program**, although our market has none. The plan names SPL Memo there: a program that owns nothing and signs for nobody, so no market can ever get a price through it.
- **The relay takes our price only if its guardian is the registrar**, so halting the market's relay takes two signatures. One signature (guardian) or one pause key pauses the price itself, which stops new positions as well.
- The market's own cap (about 180 USD a side) can never be changed; the price's cap can: down at once, up after a day. It starts at 40.
- A fix later: put the file into an upload account that belongs to the upgrade multisig's vault, propose, sign, wait 24 h, execute. **More than 10,240 bytes longer does not fit through a multisig:** first anybody sends `ExtendProgram` for the missing bytes in a transaction of its own, then the upgrade.
- Pyth's program is named in the roots, and no Pyth feed is let in. Left out, it could never be added.
- The SOL robot knows only mainnet and a local chain (`solprice/settings.ts`, `cluster`), so `new` refuses a plan for devnet until the robot learns it.
- `clients/sol-robot.mjs`, its example settings and `rehearse/sol-robot-*.mjs` are built from percolator-oracle-keeper at the commit in `clients/ROBOT.json` (`clients/build-robot.sh`); GitHub builds them again and compares.
- `clients/lean-clients.mjs` is built from percolator-lean at the commit in `clients/SOURCE.json` (`clients/build.sh`).

## Rehearsal
A local chain with mainnet's version, feature set, rent, Squads program and USDC. The price comes from three processes of the real robot; only the exchanges and pools that it asks are played. The last log is `rehearse/REHEARSAL.txt`; GitHub runs it again for every change here (`.github/workflows/mainnet-setup.yml`). `npm test` needs no chain. `test/ROWS.md` names for each check what makes it red, and the bytes that no check reads.
```
SOLANA=solana node rehearse/fetch-mainnet.mjs MAINNET_DIR      # once, only reads
MAINNET=MAINNET_DIR VALIDATOR=solana-test-validator node rehearse/rehearse.mjs OUT [part ...]
```
