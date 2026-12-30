# What makes each check of the read-back red
Made by `node test/sweep.mjs`; `npm test` makes it again and compares. On the accounts of a finished set-up every byte of every account was changed, one at a time; every number was set to 0; the set-up key was written into every account; every account was taken away, emptied and given to another program.
A row is red on the first day and later at the changes named here. "Told": the row stays right and says that its number moved.
| part | check | red on the first day | red later | only told later |
|---|---|---|---|---|
| programs | percolator: code | d:percolator: gone; one byte of the code; last byte gone | the same |  |
| programs | percolator: length | d:percolator: gone; one byte longer; last byte gone | the same |  |
| programs | percolator: runs from | p:percolator: gone; owner; empty; the set-up key in it; bytes 0-35 | the same |  |
| programs | percolator: upgrade key | d:percolator: gone; upgrade key | the same |  |
| programs | risk_controller: code | d:risk_controller: gone; one byte of the code; last byte gone | the same |  |
| programs | risk_controller: length | d:risk_controller: gone; one byte longer; last byte gone | the same |  |
| programs | risk_controller: runs from | p:risk_controller: gone; owner; empty; the set-up key in it; bytes 0-35 | the same |  |
| programs | risk_controller: upgrade key | d:risk_controller: gone; upgrade key | the same |  |
| programs | feed_relay: code | d:feed_relay: gone; one byte of the code; last byte gone | the same |  |
| programs | feed_relay: length | d:feed_relay: gone; one byte longer; last byte gone | the same |  |
| programs | feed_relay: runs from | p:feed_relay: gone; owner; empty; the set-up key in it; bytes 0-35 | the same |  |
| programs | feed_relay: upgrade key | d:feed_relay: gone; upgrade key | the same |  |
| programs | launcher: code | d:launcher: gone; one byte of the code; last byte gone | the same |  |
| programs | launcher: length | d:launcher: gone; one byte longer; last byte gone | the same |  |
| programs | launcher: runs from | p:launcher: gone; owner; empty; the set-up key in it; bytes 0-35 | the same |  |
| programs | launcher: upgrade key | d:launcher: gone; upgrade key | the same |  |
| programs | push_feed: code | d:push_feed: gone; one byte of the code; last byte gone | the same |  |
| programs | push_feed: length | d:push_feed: gone; one byte longer; last byte gone | the same |  |
| programs | push_feed: runs from | p:push_feed: gone; owner; empty; the set-up key in it; bytes 0-35 | the same |  |
| programs | push_feed: upgrade key | d:push_feed: gone; upgrade key | the same |  |
| programs | insurance_module: code | d:insurance_module: gone; one byte of the code; last byte gone | the same |  |
| programs | insurance_module: length | d:insurance_module: gone; one byte longer; last byte gone | the same |  |
| programs | insurance_module: runs from | p:insurance_module: gone; owner; empty; the set-up key in it; bytes 0-35 | the same |  |
| programs | insurance_module: upgrade key | d:insurance_module: gone; upgrade key | the same |  |
| price relay | program | relayRoot: gone; owner | the same |  |
| price relay | registrar | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-47 | the same |  |
| price relay | price program | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-15, 112-143 | the same |  |
| price relay | price set | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-15, 144-175 | the same |  |
| price relay | risk controller | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-15, 9872-9903 | the same |  |
| price relay | Pyth feeds let in | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-15 | the same |  |
| price program | program | pushRoot: gone; owner | the same |  |
| price program | admin | pushRoot: gone; empty; the set-up key in it; bytes 0-3, 8-39 | the same |  |
| price program | guardian | pushRoot: gone; empty; bytes 0-3, 40-71 | the same |  |
| price program | pauser 1 | pushRoot: gone; empty; bytes 0-3, 72-103 | the same |  |
| price program | pauser 2 | pushRoot: gone; empty; bytes 0-3, 104-135 | the same |  |
| price program | both pausers armed | pushRoot: gone; empty; bytes 0-3, 136-137 | the same |  |
| price program | wait for new keys, slots | pushRoot: gone; empty; bytes 0-3, 144-151 | the same |  |
| price program | price sets | pushRoot: gone; empty; bytes 0-3, 152-159 | pushRoot: gone; empty; bytes 0-3 | pushRoot: bytes 152-159 |
| price program | prices | pushRoot: gone; empty; bytes 0-3, 160-167 | pushRoot: gone; empty; bytes 0-3 | pushRoot: bytes 160-167 |
| price set | program | set: gone; owner | the same |  |
| price set | live keys | set: gone; empty; the set-up key in it; bytes 0-3, 5 | the same |  |
| price set | key 1 | set: gone; empty; bytes 0-3, 200-231, 244 | the same |  |
| price set | key 2 | set: gone; empty; bytes 0-3, 248-279, 292 | the same |  |
| price set | key 3 | set: gone; empty; bytes 0-3, 296-327, 340 | the same |  |
| price set | k | set: gone; empty; the set-up key in it; bytes 0-3, 8-15 | the same |  |
| price set | maxAgeSlots | set: gone; empty; the set-up key in it; bytes 0-3, 16-23 | the same |  |
| price set | maxAgeSecs | set: gone; empty; the set-up key in it; bytes 0-3, 24-31 | the same |  |
| price set | maxFutureSecs | set: gone; empty; the set-up key in it; bytes 0-3, 32-39 | the same |  |
| price set | bandBps | set: gone; empty; bytes 0-3, 40-47 | the same |  |
| price set | confCapBps | set: gone; empty; bytes 0-3, 48-55 | the same |  |
| price set | live keys in the other places | set: gone; empty; bytes 0-3, 388, 436, 484, 532, 580 | the same |  |
| price set | change waiting | set: gone; empty; bytes 0-3, 104 | the same |  |
| SOL price | program | feed: gone; owner | the same |  |
| SOL price | price set | feed: gone; empty; the set-up key in it; bytes 0-3, 32-35, 40-71 | the same |  |
| SOL price | policy | feed: gone; empty; the set-up key in it; bytes 0-3, 32-35, 72-103 | the same |  |
| SOL price | unit | feed: gone; empty; the set-up key in it; bytes 0-3, 32-35, 38 | the same |  |
| SOL price | open interest at most, USD a side | feed: gone; empty; the set-up key in it; bytes 0-3, 32-35, 528-535 | the same |  |
| SOL price | paused | feed: gone; empty; the set-up key in it; bytes 0-3, 32-35, 37 | the same |  |
| SOL price | change waiting | feed: gone; empty; the set-up key in it; bytes 0-3, 32-35, 440 | the same |  |
| exchange | program | dex: gone; owner | the same |  |
| exchange | closed | dex: gone; 0 in 0-7; bytes 7 | the same |  |
| exchange | money | dex: gone; empty; the set-up key in it; bytes 0-3, 8-39 | the same |  |
| exchange | markets | dex: gone; empty; bytes 0-3 | the same | dex: bytes 72-79 |
| launcher | owner | launcherCfg: gone; empty; bytes 0-3, 104-135 | the same |  |
| launcher | Core | launcherCfg: gone; empty; the set-up key in it; bytes 0-3, 8-39 | the same |  |
| launcher | exchange | launcherCfg: gone; empty; bytes 0-3, 40-71 | the same |  |
| launcher | money | launcherCfg: gone; empty; bytes 0-3, 72-103 | the same |  |
| launcher | loss buffer program | launcherCfg: gone; empty; bytes 0-3, 136-167 | the same |  |
| launcher | relay | launcherCfg: gone; empty; bytes 0-3, 376-407 | the same |  |
| launcher | risk controller | launcherCfg: gone; empty; bytes 0-3, 408-439 | the same |  |
| launcher | oracle adapter (stand-in, no use) | launcherCfg: gone; empty; bytes 0-3, 168-199 | the same |  |
| launcher | feed list | launcherCfg: gone; empty; bytes 0-3, 472-503 | the same |  |
| launcher | fee to the owner, bps | launcherCfg: gone; empty; bytes 0-3, 200-207 | the same |  |
| launcher | fee to the buffer, bps | launcherCfg: gone; empty; bytes 0-3, 208-215 | the same |  |
| launcher | fee to the pool, bps | launcherCfg: gone; empty; bytes 0-3, 440-447 | the same |  |
| launcher | wait before the buffer is paid out, slots | launcherCfg: gone; empty; bytes 0-3, 232-239 | the same |  |
| launcher | markets | launcherCfg: gone; empty; bytes 0-3 | the same | launcherCfg: bytes 240-247 |
| market | program | market: gone; owner | the same |  |
| market | exchange | market: gone; empty; the set-up key in it; bytes 0-3, 16-47 | the same |  |
| market | price comes from | market: gone; empty; bytes 0-3, 48-79 | the same |  |
| market | runs | market: gone; empty; the set-up key in it; bytes 0-4 | the same |  |
| market | imBps | market: gone; empty; bytes 0-3, 208-215 | the same |  |
| market | mmBps | market: gone; empty; bytes 0-3, 216-223 | the same |  |
| market | liqFeeBps | market: gone; empty; bytes 0-3, 224-231 | the same |  |
| market | tradeFeeBps | market: gone; empty; bytes 0-3, 232-239 | the same |  |
| market | maxMoveBps | market: gone; empty; bytes 0-3, 240-247 | the same |  |
| market | maxStaleness | market: gone; empty; bytes 0-3, 264-271 | the same |  |
| market | minMm | market: gone; empty; bytes 0-3, 256-263 | the same |  |
| market | fundingCfg | market: gone; empty; bytes 0-3, 272-279 | the same |  |
| market | cap in contracts, for good | market: gone; empty; bytes 0-3, 250-255 | the same |  |
| market | that cap at today's price, USD | market: gone; empty; bytes 0-3, 250-255, 283-287 | market: gone; empty; bytes 0-3 | market: bytes 250-255, 283-287 |
| market | price, USD | market: gone; empty; bytes 0-3, 283-287 | the same |  |
| market | loss buffer belongs to | market: gone; empty; bytes 0-3, 144-175 | the same |  |
| market | loss buffer, USDC | market: gone; empty; bytes 0-3, 392-394 | market: gone; empty; bytes 0-3 | market: bytes 392-399 |
| market | rent goes back to | market: gone; empty; bytes 0-3, 176-207 | the same |  |
| market | creator | record: gone; empty; bytes 0-3, 72-103 | the same |  |
| market | launcher | record: gone; empty; the set-up key in it; bytes 0-3, 8-39 | the same |  |
| market | relay: may halt | relayCfg: gone; empty; bytes 0-3, 168-199 | the same |  |
| market | relay: price | relayCfg: gone; empty; bytes 0-3, 72-103 | the same |  |
| market | relay: halted | relayCfg: gone; empty; the set-up key in it; bytes 0-3, 7 | the same |  |
| pool | program | riskCfg: gone; owner | the same |  |
| pool | takes money out | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 168-199 | the same |  |
| pool | changes limits | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 136-167 | the same |  |
| pool | lambdaBps | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 240-247 | the same |  |
| pool | kinkBps | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 248-255 | the same |  |
| pool | utilMaxBps | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 256-263 | the same |  |
| pool | spreadBps | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 264-271 | the same |  |
| pool | lLaunch | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 272-279 | the same |  |
| pool | nFloorAtoms | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 432-439 | the same |  |
| pool | money, USDC | pool: gone; empty; bytes 0-3, 104-106 | pool: gone; empty; bytes 0-3 | pool: bytes 104-111 |
| pool | account | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 104-135 | the same |  |
| loss buffer | receipt belongs to | receipt: gone; empty; bytes 0-3, 48-79 | the same |  |
| loss buffer | receipt is for | receipt: gone; empty; the set-up key in it; bytes 0-3, 16-47 | the same |  |
| loss buffer | right buffer | launcherCfg: gone; empty; the set-up key in it; bytes 0-3, 8-103, 136-167 / market: gone; empty; 0 in 8-15; the set-up key in it; bytes 8-15 / bufPool: gone; owner; empty; the set-up key in it; bytes 0-3, 5, 24-151, 160-167 | the same |  |
| loss buffer | our shares of it | receipt: gone; empty; the set-up key in it; bytes 0-3, 8-15 | receipt: gone; empty; bytes 0-3 | receipt: the set-up key in it; bytes 8-15 |
| loss buffer | of these on their way out | receipt: gone; empty; bytes 0-3, 88-95 | receipt: gone; empty; bytes 0-3 | receipt: bytes 88-95 |
| loss buffer | shares of others (1000 belong to nobody) | receipt: gone; empty; the set-up key in it; bytes 0-3, 11-15 / bufPool: gone; empty; bytes 0-3, 16-18 | the same | receipt: 0 in 8-15; bytes 8-10 / bufPool: the set-up key in it; bytes 19-23 |
| our seat | belongs to | seat: gone; owner; empty; the set-up key in it; bytes 0-3, 5-6, 16-47 | the same |  |
| our seat | money, USDC | seatPortfolio: gone; empty; bytes 0-3 | the same | seatPortfolio: bytes 104-111 |
| our seat | keys that may trade | seat: gone; owner; empty; the set-up key in it; bytes 0-3, 5-6, 144-175, 184-215, 224-255, 264-295 | the same |  |
| exchange | USDC in the vault = pool + buffer + seat | dexVault: gone; owner; empty; 0 in 64-71; 0 in 104-111; bytes 65-66, 108 | the same | dexVault: bytes 64, 67-71 |
| exchange | the vault: money | dexVault: gone; owner; empty; the set-up key in it; bytes 0-31, 108 | the same |  |
| exchange | the vault: belongs to | dexVault: gone; owner; empty; 0 in 32-39; 0 in 40-47; 0 in 48-55; 0 in 56-63; 0 in 104-111; the set-up key in it; bytes 32-63, 108 | the same |  |
| exchange | the vault: others who may take from it or close it | dexVault: gone; owner; empty; 0 in 104-111; bytes 72-75, 108, 129-132 | the same |  |
| admin multisig's USDC | account: money | money: gone; owner; empty; the set-up key in it; bytes 0-31, 108 | the same |  |
| admin multisig's USDC | account: belongs to | money: gone; owner; empty; 0 in 32-39; 0 in 40-47; 0 in 48-55; 0 in 56-63; 0 in 104-111; the set-up key in it; bytes 32-63, 108 | the same |  |
| admin multisig's USDC | account: others who may take from it or close it | money: gone; owner; empty; 0 in 104-111; bytes 72-75, 108, 129-132 | the same |  |
| admin multisig's USDC | left in it, USDC | money: gone; owner; empty; 0 in 104-111; bytes 108 | the same | money: bytes 64-71 |
| launcher | settings: program | launcherCfg: gone; owner | the same |  |
| launcher | feed list: program | registry: gone; owner | the same |  |
| market's record | program | record: gone; owner | the same |  |
| market's relay | program | relayCfg: gone; owner | the same |  |
| loss buffer | program | bufPool: gone; owner | the same |  |
| loss buffer | receipt: program | receipt: gone; owner | the same |  |
| pool | account: program | pool: gone; owner | the same |  |
| our seat | program | seat: gone; owner | the same |  |
| our seat | account: program | seatPortfolio: gone; owner | the same |  |
| our seat | record: program | seatRecord: gone; owner | the same |  |
| launcher | feeds in the list (none is needed) | registry: gone; empty; the set-up key in it; bytes 0-3, 8-15 | the same |  |
| upgrade multisig | signatures | upgrade: gone; owner; empty; 0 in 72-79; bytes 72-73, 94, 96-99 | the same |  |
| upgrade multisig | waits, seconds | upgrade: gone; owner; empty; 0 in 72-79; bytes 74-77, 94, 96-99 | the same |  |
| upgrade multisig | nobody can change it alone | upgrade: gone; owner; empty; bytes 40-71, 94, 96-99 | the same |  |
| upgrade multisig | members | upgrade: gone; owner; empty; 0 in 96-103; 0 in 104-111; 0 in 112-119; 0 in 120-127; 0 in 128-135; 0 in 136-143; 0 in 144-151; 0 in 152-159; 0 in 160-167; 0 in 168-175; 0 in 176-183; 0 in 184-191; 0 in 192-199; bytes 94, 96-198 | the same |  |
| upgrade multisig | others in it | upgrade: gone; owner; empty; 0 in 128-135; 0 in 160-167; 0 in 192-199; bytes 94, 96-99, 132, 165, 198 | the same |  |
| upgrade multisig | spending limits (money out without the other signatures) | upgrade: a spending limit | the same |  |
| upgrade multisig | signed by somebody and not executed | upgrade: proposals unreadable | the same | upgrade: a signed proposal |
| admin multisig | signatures | admin: gone; owner; empty; 0 in 72-79; bytes 72-73, 94, 96-99 | the same |  |
| admin multisig | waits, seconds | admin: gone; owner; empty; bytes 74-77, 94, 96-99 | the same |  |
| admin multisig | nobody can change it alone | admin: gone; owner; empty; bytes 40-71, 94, 96-99 | the same |  |
| admin multisig | members | admin: gone; owner; empty; 0 in 96-103; 0 in 104-111; 0 in 112-119; 0 in 120-127; 0 in 128-135; 0 in 136-143; 0 in 144-151; 0 in 152-159; 0 in 160-167; 0 in 168-175; 0 in 176-183; 0 in 184-191; 0 in 192-199; bytes 94, 96-198 | the same |  |
| admin multisig | others in it | admin: gone; owner; empty; 0 in 128-135; 0 in 160-167; 0 in 192-199; bytes 94, 96-99, 132, 165, 198 | the same |  |
| admin multisig | spending limits (money out without the other signatures) | admin: a spending limit | the same |  |
| admin multisig | signed by somebody and not executed | admin: proposals unreadable | the same | admin: a signed proposal |
| guardian multisig | signatures | guardian: gone; owner; empty; 0 in 72-79; bytes 72-73, 94, 96-99 | the same |  |
| guardian multisig | waits, seconds | guardian: gone; owner; empty; bytes 74-77, 94, 96-99 | the same |  |
| guardian multisig | nobody can change it alone | guardian: gone; owner; empty; bytes 40-71, 94, 96-99 | the same |  |
| guardian multisig | members | guardian: gone; owner; empty; 0 in 96-103; 0 in 104-111; 0 in 112-119; 0 in 120-127; 0 in 128-135; 0 in 136-143; 0 in 144-151; 0 in 152-159; 0 in 160-167; 0 in 168-175; 0 in 176-183; 0 in 184-191; 0 in 192-199; bytes 94, 96-198 | the same |  |
| guardian multisig | others in it | guardian: gone; owner; empty; 0 in 128-135; 0 in 160-167; 0 in 192-199; bytes 94, 96-99, 132, 165, 198 | the same |  |
| guardian multisig | spending limits (money out without the other signatures) | guardian: a spending limit | the same |  |
| guardian multisig | signed by somebody and not executed | guardian: proposals unreadable | the same | guardian: a signed proposal |
| price relay | pythPushProg | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-15, 48-79 | the same |  |
| price relay | ownerPyth | relayRoot: gone; empty; the set-up key in it; bytes 0-3, 8-15, 80-111 | the same |  |
| launcher | minTradeFeeBps | launcherCfg: gone; empty; bytes 0-3, 216-223 | the same |  |
| launcher | bufCooldown | launcherCfg: gone; empty; bytes 0-3, 224-231 | the same |  |
| launcher | pythPushProg | launcherCfg: gone; empty; bytes 0-3, 504-535 | the same |  |
| launcher | feedOwners | launcherCfg: gone; empty; bytes 0-3, 248-343 | the same |  |
| launcher | betaGate | launcherCfg: gone; empty; bytes 0-3, 344-375 | the same |  |
| exchange | vault | dex: gone; empty; bytes 0-3, 40-71 | the same |  |
| exchange | decimals | dex: gone; empty; the set-up key in it; bytes 0-3, 5 | the same |  |
| market | rewardRecipient | market: gone; empty; bytes 0-3, 80-111 | the same |  |
| market | insuranceAuth | market: gone; empty; bytes 0-3, 112-143 | the same |  |
| market | maxFrontBps | market: gone; empty; the set-up key in it; bytes 0-3, 6-7 | the same |  |
| market's record | market | record: gone; empty; bytes 0-3, 40-71 | the same |  |
| market's record | marketId | record: gone; empty; bytes 0-3, 104-111 / market: 0 in 8-15; the set-up key in it; bytes 8-15 | the same |  |
| market's record | oracleClass | record: gone; empty; the set-up key in it; bytes 0-3, 6 | the same |  |
| market's record | adapterCfg | record: gone; empty; bytes 0-3, 176-207 | the same |  |
| market's record | protocolBps | record: gone; empty; bytes 0-3, 112-119 | the same |  |
| market's record | bufferBps | record: gone; empty; bytes 0-3, 160-167 | the same |  |
| market's record | liquidityBps | record: gone; empty; bytes 0-3, 208-215 | the same |  |
| market's record | tradeFeeBps | record: gone; empty; bytes 0-3, 152-159 | the same |  |
| market's relay | sourceType | relayCfg: gone; empty; bytes 0-3, 5 | the same |  |
| market's relay | mode | relayCfg: gone; empty; the set-up key in it; bytes 0-3, 6 | the same |  |
| market's relay | percolator | relayCfg: gone; empty; the set-up key in it; bytes 0-3, 8-39 | the same |  |
| market's relay | feed | relayCfg: gone; empty; bytes 0-3, 40-71 | the same |  |
| market's relay | sourceOwner | relayCfg: gone; empty; bytes 0-3, 104-135 | the same |  |
| market's relay | sourceFeedId | relayCfg: gone; empty; bytes 0-3, 136-167 | the same |  |
| market's relay | market | relayCfg: gone; empty; bytes 0-3, 232-263 | the same |  |
| market's relay | marketId | market: 0 in 8-15; the set-up key in it; bytes 8-15 / relayCfg: gone; empty; bytes 0-3, 264-271 | the same |  |
| market's relay | pdaBump | relayCfg: gone; empty; bytes 0-3, 272 | the same |  |
| market's relay | maxSourceAge | relayCfg: gone; empty; bytes 0-3, 200-207 | the same |  |
| market's relay | maxConfBps | relayCfg: gone; empty; bytes 0-3, 208-215 | the same |  |
| market's relay | ewmaAlphaBps | relayCfg: gone; empty; bytes 0-3, 280-287 | the same |  |
| market's relay | ewmaMaxDevBps | relayCfg: gone; empty; bytes 0-3, 288-295 | the same |  |
| market's relay | multBps | relayCfg: gone; empty; bytes 0-3, 304-311 | the same |  |
| market's relay | minFundDt | relayCfg: gone; empty; bytes 0-3, 312-319 | the same |  |
| market's relay | rootIdx | relayCfg: gone; empty; bytes 0-3, 346 | the same |  |
| pool | percolator | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7-39 | the same |  |
| pool | dex | pool: gone; empty; the set-up key in it; bytes 0-3, 8-39 / riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 40-71 | the same |  |
| pool | market | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 72-103 | the same |  |
| pool | marketId | market: 0 in 8-15; the set-up key in it; bytes 8-15 / riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 232-239 | the same |  |
| pool | riskKey | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 200-231 | the same |  |
| pool | venueMode | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 5, 7 | the same |  |
| pool | attMaxTier | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 6-7 | the same |  |
| pool | thr | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 288-311 | the same |  |
| pool | lev | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 312-335 | the same |  |
| pool | epochSlots | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 336-343 | the same |  |
| pool | minAgeSlots | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 344-351 | the same |  |
| pool | reportTtl | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 424-431 | the same |  |
| pool | padBps | riskCfg: gone; empty; the set-up key in it; bytes 0-3, 7, 464-471 | the same |  |
| pool | owner | pool: gone; empty; bytes 0-3, 40-71 | the same |  |
| pool | a program that may trade for it | pool: gone; empty; bytes 0-3, 72-103 | the same |  |
| our seat | dex | seatPortfolio: gone; empty; the set-up key in it; bytes 0-3, 8-39 | the same |  |
| our seat | owner | seatPortfolio: gone; empty; bytes 0-3, 40-71 | the same |  |
| our seat | a program that may trade for it | seatPortfolio: gone; empty; bytes 0-3, 72-103 | the same |  |
| our seat | record: of | seatRecord: gone; empty; bytes 0-3, 48-79 | the same |  |
| our seat | record: at | seatRecord: gone; empty; the set-up key in it; bytes 0-3, 16-47 | the same |  |
| loss buffer | poolKind | bufPool: gone; empty; the set-up key in it; bytes 0-3, 5 | the same |  |
| loss buffer | cooldownSlots | bufPool: gone; empty; the set-up key in it; bytes 0-3, 8-15 | the same |  |
| loss buffer | withdrawDelaySlots | bufPool: gone; empty; bytes 0-3, 152-159 | the same |  |
| loss buffer | percolator | bufPool: gone; empty; the set-up key in it; bytes 0-3, 24-55 | the same |  |
| loss buffer | dex | bufPool: gone; empty; bytes 0-3, 56-87 | the same |  |
| loss buffer | market | bufPool: gone; empty; bytes 0-3, 88-119 | the same |  |
| loss buffer | quoteMint | bufPool: gone; empty; bytes 0-3, 120-151 | the same |  |
| loss buffer | marketId | market: 0 in 8-15; the set-up key in it; bytes 8-15 / bufPool: gone; empty; bytes 0-3, 160-167 | the same |  |
| our seat | rcfg | seat: gone; owner; empty; the set-up key in it; bytes 0-3, 5-6, 48-79 | the same |  |
| our seat | portfolio | seat: gone; owner; empty; the set-up key in it; bytes 0-3, 5-6, 80-111 | the same |  |
| set-up key | stands in no account of the set-up | d:percolator: gone / d:risk_controller: gone / d:feed_relay: gone / d:launcher: gone / d:push_feed: gone / d:insurance_module: gone | the same |  |
## Bytes that no check reads
| account | bytes in all | not read | what they are |
|---|---|---|---|
| relayRoot | 10048 | bytes 4-7, 176-9871, 9904-10047 | version and bump, free bytes, 55 free places for feeds (none is used while the count is 0) |
| pushRoot | 192 | bytes 4-7, 138-143, 168-191 | version and bump, free bytes |
| dex | 80 | bytes 4, 6 | bump; that the money may be frozen by its maker (USDC can) |
| dexVault | 165 | bytes 76-107, 109-128, 133-164 | address behind a 'nobody' (the 'nobody' is read), rent mark, amount for a delegate that is not there |
| set | 640 | bytes 4, 6-7, 56-103, 105-199, 232-243, 245-247, 280-291, 293-295, 328-339, 341-387, 389-435, 437-483, 485-531, 533-579, 581-639 | version, free bytes; the parameters before the last change; the change that waits (that there is none is read); since when each key counts (all three post before the market is made); free places (that none is live is read) |
| feed | 576 | bytes 4-31, 36, 39, 104-439, 441-527, 536-575 | price, time and posts of the keys, new every second (the run checks them before the market); the change that waits (that there is none is read); version, free bytes |
| launcherCfg | 544 | bytes 4-7, 448-471, 536-543 | version, free bytes |
| registry | 11328 | bytes 4-7, 16-11327 | version, free places (none is used while the count is 0) |
| record | 272 | bytes 4-5, 7, 120-151, 168-175, 216-271 | bump of the fee account; the launcher's mark 'verified' and the relay's bump, both 0 until somebody asks for that mark (`Activate`, no part of the set-up); sums paid out, slot of the launch, free bytes |
| market | 424 | bytes 5, 248-249, 280-282, 288-391, 400-423 | free byte; the lowest bytes of cap and price (too small to leave their limits); what trading moves: funding, open interest, positions, profits, rewards; the numbers of an ended market (that it runs is read) |
| receipt | 128 | bytes 4-7, 80-87, 96-127 | version, slots of the last deposit and of a payout under way (the amount under way is read) |
| relayCfg | 352 | bytes 4, 216-231, 273-279, 296-303, 320-345, 347-351 | version, slots, counters and average that the relay writes at each price, free bytes |
| pool | 904 | bytes 4-7, 112-903 | version, free bytes; margin and positions, which trading moves |
| seatPortfolio | 904 | bytes 4-7, 112-903 | as in pool |
| bufPool | 168 | bytes 4, 6-7 | bump, free bytes |
| riskCfg | 472 | bytes 4, 280-287, 352-423, 440-463 | bump; the pool's own memory: step of its limit, reports, last target |
| seat | 320 | bytes 4, 7-15, 112-143, 176-183, 216-223, 256-263, 296-319 | bump; a waiting order and its time; the end of each trading key (that there is no key is read) |
| upgrade | 231 | bytes 0-39, 78-93, 95, 199-230 | its birth key, numbers of the proposals (they are read one by one), bump, unused end |
| admin | 264 | bytes 0-39, 78-93, 95, 199-263 | as in upgrade; after the end stands what is left of the set-up key |
| guardian | 231 | bytes 0-39, 78-93, 95, 199-230 | as in upgrade |
| money | 165 | bytes 76-107, 109-128, 133-164 | as in dexVault |
| seatRecord | 80 | bytes 4-15 | bump, version, side and size, which trading moves |
