# Set-up sheet: PRACTICE CHAIN

Chain 4RaWk1Efw3A2XGNMyaP7HxjuTxZyXjcVGbT1CTo5AhnS. Plan 6d6976295e7dbbc123de42e599c57def6898578048872100f7c8bfe74b290cd3. Written 2026-12-30T05:39:38.886Z from the chain, final on both nodes.
**All 194 checks are right.** Spent by the set-up key: 1.891524 SOL.

## Roles
| role | address | who | what it can do | can it be given to another later? |
|---|---|---|---|---|
| Upgrade key of all six programs | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | upgrade multisig, 2 of 3, waits 12 s | replaces any program, so also takes any money | yes, by itself |
| Price admin (price program) | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | admin multisig, 2 of 3, no wait | announces a new price key (waits), raises the cap (waits), lowers it at once | NEVER |
| Guardian (price program) | AH4coC1r5AzadsSLsA4APWJ4JS1mPMvQBdV63v9JqBJJ | guardian multisig, 1 of 3, no wait | pauses the price, takes a price key out, stops an announced change, lowers the cap; makes no price | NEVER |
| Pauser 1 / pauser 2 | 3uLdu2Z2kfKfpi31h7RkDZAZhgTGedGGkzzXN7AuyTb9 / GscbG8LwsuMad4dhM9PUD28oYeTvVuYBzFvPZenrzTTj | one key each | pauses the price once, then is spent until the guardian arms it again | yes, by the guardian |
| Price keys | G5A1RRWnKgRmwWHFrK8ZuvNFHdjsx9WUYu4qRVto1Ymw / 8nXm1b5Mz35K7RJ8zEhF29K72xHHD2BzhuR19TubJP27 / 8vooX8yH5avXyGy14ZQcdffAV4BoUPTDkUtbVuaXoXUZ | one key each, 2 must agree | make the price and sign orders | yes, by admin (waits) and guardian |
| Registrar (price relay) | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | admin multisig, 2 of 3, no wait | names the price set for new markets, lets Pyth feeds in | NEVER |
| Who can halt this market's price | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | admin multisig, 2 of 3, no wait | halts and starts the market's relay | NEVER for this market |
| Owner of the launcher | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | admin multisig, 2 of 3, no wait | gets a fifth of the trading fees | NEVER for this launcher |
| Creator of the market; pool; loss buffer; our seat | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | admin multisig, 2 of 3, no wait | takes pool, buffer and seat out, changes the pool's limits | NEVER |
| Set-up key | 8Dnq7rPddPPgc5yVhEkzaMLm3iRi3oc8nvRBaPEFiBLm | one key on the computer that ran this | nothing any more: it stands in no account. Send its rest of SOL away | - |

## Programs
| program | address | sha256 | bytes |
|---|---|---|---|
| percolator | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf | 244752 |
| risk_controller | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b | 188152 |
| feed_relay | GeRSd1xDoCHCysqAE9G3JfETRdGHq3ZAGeYSAqz7zt8w | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b | 73864 |
| launcher | 6rqQSNtm59Sb5SjnUPRDqWEn3BaG6LpdyNrpSXJXAG3S | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 | 72328 |
| push_feed | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d | 50496 |
| insurance_module | 6byBHspQwDdbaWEUpXi5pdgretAdPEw6xdeoZKVDtroR | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb | 46640 |

## Multisigs
Money and roles belong to the **vault**. Never send money to the multisig's own address.

| multisig | its address | its vault |
|---|---|---|
| upgrade | Hzzp2nPYsvDtYDZTmg4vigdaWpmfL6vb2EEKpg1rmLQL | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| admin | HNcJnJn8Y6YpXB2x5UUAunTi5U8q3pytWApDi4DaWEx5 | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| guardian | 4mjUnzpjZhbL61aXAoL9nCoQGGdNpq6y5zSgugp2TsaV | AH4coC1r5AzadsSLsA4APWJ4JS1mPMvQBdV63v9JqBJJ |

## Accounts
| what | address |
|---|---|
| exchange | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| exchange's USDC | 3kwESxza9sd2RyaMEe57pYuGQgG1jQqxw8TW3a2pCzJw |
| price relay, root | 8T1zCvw6SKUyWEUt2bwsqWjNRXMUdRR1pPSySpUXrdSu |
| price program, root | EaETyibdJ1j8j31wUbKa5WnAKQ3dmnb4RgxEdoPq2KnD |
| launcher settings | CR6N2dmXiyYCspc9vWqcSqguoyykudYjJ8bSGfdAzrZX |
| launcher feed list | 7H95Cnow6XQnJ99Wm1RGAu534xuyYjxTyijAHmno4Zr1 |
| price set | BhCMKVto1RgwuUcyDnM2twCK41BrPBmywswWrNBQrdHY |
| SOL price | HPxpr6K23Cqak3bR9ML4sb8RMgBnDsGFP3XUTTH8EXV1 |
| market SOL/USD | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua |
| market's record | DjeGCwGmWXBw5wvsEXFay65mTEGF6nodvoiCz85pEyef |
| market's relay | HwWv1c1xgRRZZRhjMXWQqDDNE8PjiJyxkPzdjKu4tXY1 |
| loss buffer | 4LFqNJBWomHZisNziHC8HNP69BBqY3opi6zUq78bk5W2 |
| our receipt of the buffer | GGBdxBHJL5xWcZdqH3FjPg6eaMTQYx7SnjXqztSFPSTA |
| pool settings | 3fsokDoKaa4aZfRmRp2mu3pC1ZjfAw4Q6JqDDYsPiMF6 |
| pool account | DUDSYiZEzPv54S3kznb1Pwd7UpWeAWRhLnbP5xT5pFgh |
| our seat | 9QHLziB68RFpvRt8g2vW7mVgfGU8CHp27vbu5jd1jdzq |
| our seat's account | 7cTAAUReBxYtxGv6CwB7VrdKWmgjhC3pbtzf3bLEtrKe |
| admin multisig's USDC | 9narmZQx7PNt517L89WYtBzCbzKdz6HtfXAgesUs2tUW |
| money (USDC) | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |

## Every check
|  | part | what | on the chain | wanted |
|---|---|---|---|---|
| ok | programs | percolator: code | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf |
| ok | programs | percolator: length | 244752 | 244752 |
| ok | programs | percolator: runs from | ZngoeL8h7YXq18Q7qcquzEYLyVAEwW4oc8iBUyWhNs6 | ZngoeL8h7YXq18Q7qcquzEYLyVAEwW4oc8iBUyWhNs6 |
| ok | programs | percolator: upgrade key | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| ok | programs | risk_controller: code | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b |
| ok | programs | risk_controller: length | 188152 | 188152 |
| ok | programs | risk_controller: runs from | BRFkfcmhtQfyjpzreaxVz5HZ3GPP3FjiRET98wgfYNs3 | BRFkfcmhtQfyjpzreaxVz5HZ3GPP3FjiRET98wgfYNs3 |
| ok | programs | risk_controller: upgrade key | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| ok | programs | feed_relay: code | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b |
| ok | programs | feed_relay: length | 73864 | 73864 |
| ok | programs | feed_relay: runs from | HoDXQKXQwYKggRkFHVKhEkLCgEpAQdHYn2UpZy2MsAL9 | HoDXQKXQwYKggRkFHVKhEkLCgEpAQdHYn2UpZy2MsAL9 |
| ok | programs | feed_relay: upgrade key | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| ok | programs | launcher: code | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 |
| ok | programs | launcher: length | 72328 | 72328 |
| ok | programs | launcher: runs from | HjfDdt8N1ZNj6jo4B2PXk8frTyN49a74UnXjxhSoN79L | HjfDdt8N1ZNj6jo4B2PXk8frTyN49a74UnXjxhSoN79L |
| ok | programs | launcher: upgrade key | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| ok | programs | push_feed: code | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d |
| ok | programs | push_feed: length | 50496 | 50496 |
| ok | programs | push_feed: runs from | CwXxT7UbYzdP2N342vXiYRS97a1oCd1MfZFqnQ7gXTEg | CwXxT7UbYzdP2N342vXiYRS97a1oCd1MfZFqnQ7gXTEg |
| ok | programs | push_feed: upgrade key | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| ok | programs | insurance_module: code | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb |
| ok | programs | insurance_module: length | 46640 | 46640 |
| ok | programs | insurance_module: runs from | 2Ao7XnWfD4YUDfoktTmsMn18db8fL37tfZkGSgdRUUZk | 2Ao7XnWfD4YUDfoktTmsMn18db8fL37tfZkGSgdRUUZk |
| ok | programs | insurance_module: upgrade key | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 | 52pUVPgi8V2c86sKW6G2sKYoffoLLJN391qvXq2izSy3 |
| ok | price relay | program | GeRSd1xDoCHCysqAE9G3JfETRdGHq3ZAGeYSAqz7zt8w | GeRSd1xDoCHCysqAE9G3JfETRdGHq3ZAGeYSAqz7zt8w |
| ok | price relay | registrar | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | price relay | price program | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE |
| ok | price relay | price set | BhCMKVto1RgwuUcyDnM2twCK41BrPBmywswWrNBQrdHY | BhCMKVto1RgwuUcyDnM2twCK41BrPBmywswWrNBQrdHY |
| ok | price relay | risk controller | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT |
| ok | price relay | Pyth feeds let in | 0 | 0 |
| ok | price program | program | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE |
| ok | price program | admin | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | price program | guardian | AH4coC1r5AzadsSLsA4APWJ4JS1mPMvQBdV63v9JqBJJ | AH4coC1r5AzadsSLsA4APWJ4JS1mPMvQBdV63v9JqBJJ |
| ok | price program | pauser 1 | 3uLdu2Z2kfKfpi31h7RkDZAZhgTGedGGkzzXN7AuyTb9 | 3uLdu2Z2kfKfpi31h7RkDZAZhgTGedGGkzzXN7AuyTb9 |
| ok | price program | pauser 2 | GscbG8LwsuMad4dhM9PUD28oYeTvVuYBzFvPZenrzTTj | GscbG8LwsuMad4dhM9PUD28oYeTvVuYBzFvPZenrzTTj |
| ok | price program | both pausers armed | true | true |
| ok | price program | wait for new keys, slots | 216000 | 216000 |
| ok | price program | price sets | 1 | 1 |
| ok | price program | prices | 1 | 1 |
| ok | price set | program | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE |
| ok | price set | live keys | 3 | 3 |
| ok | price set | key 1 | G5A1RRWnKgRmwWHFrK8ZuvNFHdjsx9WUYu4qRVto1Ymw | G5A1RRWnKgRmwWHFrK8ZuvNFHdjsx9WUYu4qRVto1Ymw |
| ok | price set | key 2 | 8nXm1b5Mz35K7RJ8zEhF29K72xHHD2BzhuR19TubJP27 | 8nXm1b5Mz35K7RJ8zEhF29K72xHHD2BzhuR19TubJP27 |
| ok | price set | key 3 | 8vooX8yH5avXyGy14ZQcdffAV4BoUPTDkUtbVuaXoXUZ | 8vooX8yH5avXyGy14ZQcdffAV4BoUPTDkUtbVuaXoXUZ |
| ok | price set | k | 2 | 2 |
| ok | price set | maxAgeSlots | 75 | 75 |
| ok | price set | maxAgeSecs | 30 | 30 |
| ok | price set | maxFutureSecs | 10 | 10 |
| ok | price set | bandBps | 50 | 50 |
| ok | price set | confCapBps | 50 | 50 |
| ok | price set | change waiting | 0 | 0 |
| ok | SOL price | program | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE |
| ok | SOL price | price set | BhCMKVto1RgwuUcyDnM2twCK41BrPBmywswWrNBQrdHY | BhCMKVto1RgwuUcyDnM2twCK41BrPBmywswWrNBQrdHY |
| ok | SOL price | policy | 0707070707070707070707070707070707070707070707070707070707070707 | 0707070707070707070707070707070707070707070707070707070707070707 |
| ok | SOL price | unit | 0 | 0 |
| ok | SOL price | open interest at most, USD a side | 40 | 40 |
| ok | SOL price | paused | false | false |
| ok | SOL price | change waiting | 0 | 0 |
| ok | exchange | program | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY |
| ok | exchange | closed | true | true |
| ok | exchange | money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | exchange | markets | 1 | 1 |
| ok | launcher | owner | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | launcher | Core | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY |
| ok | launcher | exchange | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| ok | launcher | money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | launcher | loss buffer program | 6byBHspQwDdbaWEUpXi5pdgretAdPEw6xdeoZKVDtroR | 6byBHspQwDdbaWEUpXi5pdgretAdPEw6xdeoZKVDtroR |
| ok | launcher | relay | GeRSd1xDoCHCysqAE9G3JfETRdGHq3ZAGeYSAqz7zt8w | GeRSd1xDoCHCysqAE9G3JfETRdGHq3ZAGeYSAqz7zt8w |
| ok | launcher | risk controller | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT |
| ok | launcher | oracle adapter (stand-in, no use) | MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr | MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr |
| ok | launcher | feed list | 7H95Cnow6XQnJ99Wm1RGAu534xuyYjxTyijAHmno4Zr1 | 7H95Cnow6XQnJ99Wm1RGAu534xuyYjxTyijAHmno4Zr1 |
| ok | launcher | fee to the owner, bps | 2000 | 2000 |
| ok | launcher | fee to the buffer, bps | 1600 | 1600 |
| ok | launcher | fee to the pool, bps | 4800 | 4800 |
| ok | launcher | wait before the buffer is paid out, slots | 4500 | 4500 |
| ok | launcher | markets | 1 | 1 |
| ok | market | program | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY |
| ok | market | exchange | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| ok | market | price comes from | 6fWDLtPf7qRYHgLYbs9RZTr1pgPfJ6FvP8zqtm8UCRN | 6fWDLtPf7qRYHgLYbs9RZTr1pgPfJ6FvP8zqtm8UCRN |
| ok | market | runs | Active | Active |
| ok | market | imBps | 2000 | 2000 |
| ok | market | mmBps | 1000 | 1000 |
| ok | market | liqFeeBps | 50 | 50 |
| ok | market | tradeFeeBps | 10 | 10 |
| ok | market | maxMoveBps | 90 | 90 |
| ok | market | maxStaleness | 9000 | 9000 |
| ok | market | minMm | 1000 | 1000 |
| ok | market | fundingCfg | 1013309937633198080 | 1013309937633198080 |
| ok | market | cap in contracts fits the price's cap | true | true |
| ok | market | price inside the plan | true | true |
| ok | market | loss buffer belongs to | 4LFqNJBWomHZisNziHC8HNP69BBqY3opi6zUq78bk5W2 | 4LFqNJBWomHZisNziHC8HNP69BBqY3opi6zUq78bk5W2 |
| ok | market | loss buffer, USDC | 50.00 | 50.00 |
| ok | market | rent goes back to | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | market | creator | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | market | launcher | CR6N2dmXiyYCspc9vWqcSqguoyykudYjJ8bSGfdAzrZX | CR6N2dmXiyYCspc9vWqcSqguoyykudYjJ8bSGfdAzrZX |
| ok | market | relay: may halt | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | market | relay: price | HPxpr6K23Cqak3bR9ML4sb8RMgBnDsGFP3XUTTH8EXV1 | HPxpr6K23Cqak3bR9ML4sb8RMgBnDsGFP3XUTTH8EXV1 |
| ok | market | relay: halted | 0 | 0 |
| ok | pool | program | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT | C9rJxeTyFhvZCB7j5L6wVAKhm1iKBpAXnr5KAKnGYwAT |
| ok | pool | takes money out | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | pool | changes limits | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | pool | lambdaBps | 10000 | 10000 |
| ok | pool | kinkBps | 5000 | 5000 |
| ok | pool | utilMaxBps | 200 | 200 |
| ok | pool | spreadBps | 100 | 100 |
| ok | pool | lLaunch | 200 | 200 |
| ok | pool | nFloorAtoms | 200000000 | 200000000 |
| ok | pool | money, USDC | 130.00 | 130.00 |
| ok | pool | account | DUDSYiZEzPv54S3kznb1Pwd7UpWeAWRhLnbP5xT5pFgh | DUDSYiZEzPv54S3kznb1Pwd7UpWeAWRhLnbP5xT5pFgh |
| ok | loss buffer | receipt belongs to | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | loss buffer | receipt is for | 4LFqNJBWomHZisNziHC8HNP69BBqY3opi6zUq78bk5W2 | 4LFqNJBWomHZisNziHC8HNP69BBqY3opi6zUq78bk5W2 |
| ok | loss buffer | right buffer | true | true |
| ok | loss buffer | nobody else is in it | 1000 | 1000 |
| ok | our seat | belongs to | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz | 6MCLqE3UEyzrph7ERH2cf7NpcRSShM4toUoaaeRcQJRz |
| ok | our seat | money, USDC | 20.00 | 20.00 |
| ok | our seat | keys that may trade | 0 | 0 |
| ok | exchange | USDC in the vault = pool + buffer + seat | 200.00 | 200.00 |
| ok | upgrade multisig | signatures | 2 | 2 |
| ok | upgrade multisig | waits, seconds | 12 | 12 |
| ok | upgrade multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | upgrade multisig | members | Fign1PEi2ejAa8u3zRw6AubV1tEiTd618cBSzn957diN H5pJSR8HkzB4E2DM5138niPBGSEkA1VMAwQLgswCjKwp HH1hF83CPQHhiJkLC1cDKx28EEXodG6F8rTCUtDw9j6m | Fign1PEi2ejAa8u3zRw6AubV1tEiTd618cBSzn957diN H5pJSR8HkzB4E2DM5138niPBGSEkA1VMAwQLgswCjKwp HH1hF83CPQHhiJkLC1cDKx28EEXodG6F8rTCUtDw9j6m |
| ok | upgrade multisig | others in it | 0 | 0 |
| ok | admin multisig | signatures | 2 | 2 |
| ok | admin multisig | waits, seconds | 0 | 0 |
| ok | admin multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | admin multisig | members | Fign1PEi2ejAa8u3zRw6AubV1tEiTd618cBSzn957diN H5pJSR8HkzB4E2DM5138niPBGSEkA1VMAwQLgswCjKwp HH1hF83CPQHhiJkLC1cDKx28EEXodG6F8rTCUtDw9j6m | Fign1PEi2ejAa8u3zRw6AubV1tEiTd618cBSzn957diN H5pJSR8HkzB4E2DM5138niPBGSEkA1VMAwQLgswCjKwp HH1hF83CPQHhiJkLC1cDKx28EEXodG6F8rTCUtDw9j6m |
| ok | admin multisig | others in it | 0 | 0 |
| ok | guardian multisig | signatures | 1 | 1 |
| ok | guardian multisig | waits, seconds | 0 | 0 |
| ok | guardian multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | guardian multisig | members | Fign1PEi2ejAa8u3zRw6AubV1tEiTd618cBSzn957diN H5pJSR8HkzB4E2DM5138niPBGSEkA1VMAwQLgswCjKwp HH1hF83CPQHhiJkLC1cDKx28EEXodG6F8rTCUtDw9j6m | Fign1PEi2ejAa8u3zRw6AubV1tEiTd618cBSzn957diN H5pJSR8HkzB4E2DM5138niPBGSEkA1VMAwQLgswCjKwp HH1hF83CPQHhiJkLC1cDKx28EEXodG6F8rTCUtDw9j6m |
| ok | guardian multisig | others in it | 0 | 0 |
| ok | price relay | pythPushProg | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT |
| ok | price relay | ownerPyth | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ |
| ok | launcher | minTradeFeeBps | 5 | 5 |
| ok | launcher | bufCooldown | 150 | 150 |
| ok | launcher | pythPushProg | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT |
| ok | launcher | feedOwners | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ 11111111111111111111111111111111 11111111111111111111111111111111 | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ 11111111111111111111111111111111 11111111111111111111111111111111 |
| ok | launcher | betaGate | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | exchange | vault | 3kwESxza9sd2RyaMEe57pYuGQgG1jQqxw8TW3a2pCzJw | 3kwESxza9sd2RyaMEe57pYuGQgG1jQqxw8TW3a2pCzJw |
| ok | exchange | decimals | 6 | 6 |
| ok | market | rewardRecipient | 7k8ZeXwNZ5nJum35Kw18zR3MZBw9DWRcj6a2ccq7fANf | 7k8ZeXwNZ5nJum35Kw18zR3MZBw9DWRcj6a2ccq7fANf |
| ok | market | insuranceAuth | nothing | nothing |
| ok | market | maxFrontBps | 0 | 0 |
| ok | market's record | market | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua |
| ok | market's record | marketId | 1 | 1 |
| ok | market's record | oracleClass | 1 | 1 |
| ok | market's record | adapterCfg | HwWv1c1xgRRZZRhjMXWQqDDNE8PjiJyxkPzdjKu4tXY1 | HwWv1c1xgRRZZRhjMXWQqDDNE8PjiJyxkPzdjKu4tXY1 |
| ok | market's record | protocolBps | 2000 | 2000 |
| ok | market's record | bufferBps | 1600 | 1600 |
| ok | market's record | liquidityBps | 4800 | 4800 |
| ok | market's record | tradeFeeBps | 10 | 10 |
| ok | market's relay | sourceType | 4 | 4 |
| ok | market's relay | mode | 1 | 1 |
| ok | market's relay | percolator | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY |
| ok | market's relay | feed | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| ok | market's relay | sourceOwner | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE | AH1xyATnXMQdqLynZVkJ62WMEiThX9MrucY3gTX2x3DE |
| ok | market's relay | sourceFeedId | 9ee0ef7bb80619ebdf9c283d4cb14994b2dcb40abd9f6f7a1c8fcbe4d66119e7 | 9ee0ef7bb80619ebdf9c283d4cb14994b2dcb40abd9f6f7a1c8fcbe4d66119e7 |
| ok | market's relay | market | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua |
| ok | market's relay | marketId | 1 | 1 |
| ok | market's relay | pdaBump | 255 | 255 |
| ok | market's relay | maxSourceAge | 150 | 150 |
| ok | market's relay | maxConfBps | 200 | 200 |
| ok | market's relay | ewmaAlphaBps | 0 | 0 |
| ok | market's relay | ewmaMaxDevBps | 0 | 0 |
| ok | market's relay | multBps | 10000 | 10000 |
| ok | market's relay | minFundDt | 25 | 25 |
| ok | market's relay | rootIdx | 0 | 0 |
| ok | pool | percolator | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY |
| ok | pool | dex | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| ok | pool | market | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua |
| ok | pool | marketId | 1 | 1 |
| ok | pool | riskKey | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | pool | venueMode | 0 | 0 |
| ok | pool | attMaxTier | 1 | 1 |
| ok | pool | thr | 5000000000 20000000000 100000000000 | 5000000000 20000000000 100000000000 |
| ok | pool | lev | 300 500 500 | 300 500 500 |
| ok | pool | epochSlots | 12 | 12 |
| ok | pool | minAgeSlots | 0 | 0 |
| ok | pool | reportTtl | 216000 | 216000 |
| ok | pool | padBps | 2000 | 2000 |
| ok | pool | dex | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| ok | pool | owner | Fw73a7S6qoTzuEx1E8CDVqPA4gpJHtDYXVSem9SLtdkp | Fw73a7S6qoTzuEx1E8CDVqPA4gpJHtDYXVSem9SLtdkp |
| ok | loss buffer | poolKind | 1 | 1 |
| ok | loss buffer | cooldownSlots | 150 | 150 |
| ok | loss buffer | withdrawDelaySlots | 4500 | 4500 |
| ok | loss buffer | percolator | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY | EpbjAibS1MBLzV1dEJKzNtsvra7La2BKbN81MVC7sAwY |
| ok | loss buffer | dex | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 | 4TRePirWdafGgMbb2Y2eSWqBQgcN4mJpgX6f4dsiadq7 |
| ok | loss buffer | market | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua | 2biH9pGeD586kXX22pJb5QdreexmqLeY5UNr1nXwduua |
| ok | loss buffer | quoteMint | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | loss buffer | marketId | 1 | 1 |
| ok | our seat | rcfg | 3fsokDoKaa4aZfRmRp2mu3pC1ZjfAw4Q6JqDDYsPiMF6 | 3fsokDoKaa4aZfRmRp2mu3pC1ZjfAw4Q6JqDDYsPiMF6 |
| ok | our seat | portfolio | 7cTAAUReBxYtxGv6CwB7VrdKWmgjhC3pbtzf3bLEtrKe | 7cTAAUReBxYtxGv6CwB7VrdKWmgjhC3pbtzf3bLEtrKe |
| ok | set-up key | stands in no account of the set-up | nowhere | nowhere |
