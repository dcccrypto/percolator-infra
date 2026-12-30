# Set-up sheet: PRACTICE CHAIN

Chain AzScSYgHT8SVeu99vKZeR5LUkpdAjaHU5eYjAnMyTAZC. Plan dfccd42cea74f1d085c3581f6a980cacca7fbb4b71ee984eaf4404839819e364. Written 2026-12-30T09:20:00.612Z from the chain, final on both nodes.
**All 228 checks are right.** Spent by the set-up key: 1.891524 SOL.

## Roles
| role | address | who | what it can do | can it be given to another later? |
|---|---|---|---|---|
| Upgrade key of all six programs | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | upgrade multisig, 2 of 3, waits 12 s | replaces any program, so also takes any money | yes, by itself |
| Price admin (price program) | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | admin multisig, 2 of 3, no wait | announces a new price key (waits), raises the cap (waits), lowers it at once | NEVER |
| Guardian (price program) | 3pe4zx1kLMfrMPoWroxVf2u6sekju6uTCTbkKfuFetiH | guardian multisig, 1 of 3, no wait | pauses the price, takes a price key out, stops an announced change, lowers the cap; makes no price | NEVER |
| Pauser 1 / pauser 2 | Fi3w3LsJrb8NY1NAWNYK3PMdMVvoL8bZnSov9YFw5AZW / GS5Xxjn5YfHMUFS1YEPWRX6pPSnUtGxDubM9sMx2ouL2 | one key each | pauses the price once, then is spent until the guardian arms it again | yes, by the guardian |
| Price keys | 3Y54bZMHiRn9o6hhX4b6dhmKq31k5hF4cXJB2wdqzGr5 / FoxFHL8YLEWDRgnM58wtn56hMZadvXtxHozu4oQuQRoA / HrdvZAqJWayeDxBE2C9CUUj76upqh7cPXPMnEJXoiC37 | one key each, 2 must agree | make the price and sign orders | yes, by admin (waits) and guardian |
| Registrar (price relay) | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | admin multisig, 2 of 3, no wait | names the price set for new markets, lets Pyth feeds in | NEVER |
| Who can halt this market's price | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | admin multisig, 2 of 3, no wait | halts and starts the market's relay | NEVER for this market |
| Owner of the launcher | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | admin multisig, 2 of 3, no wait | gets a fifth of the trading fees | NEVER for this launcher |
| Creator of the market; pool; loss buffer; our seat | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | admin multisig, 2 of 3, no wait | takes pool, buffer and seat out, changes the pool's limits | NEVER |
| Set-up key | 9pSJ5w2h2juUTZfHvQu8E7wgkDWtVUnoyjX3F8LF6swh | one key on the computer that ran this | nothing any more: it stands in no account. Send its rest of SOL away | - |

## Programs
| program | address | sha256 | bytes |
|---|---|---|---|
| percolator | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf | 244752 |
| risk_controller | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b | 188152 |
| feed_relay | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b | 73864 |
| launcher | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 | 72328 |
| push_feed | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d | 50496 |
| insurance_module | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb | 46640 |

## Multisigs
Money and roles belong to the **vault**. Never send money to the multisig's own address.

| multisig | its address | its vault |
|---|---|---|
| upgrade | GzdeJNubSPEhNmoNreneDwroCH18LDBDbKKYa1KLmwBf | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| admin | 55SRiu87PJ3SRsRTrJF5dZGGxiU8uTWthXXFUYvoxBiT | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| guardian | DutvGryJdYVzg96QwDRTx38RomzYvzjxXAQtT4JFNanv | 3pe4zx1kLMfrMPoWroxVf2u6sekju6uTCTbkKfuFetiH |

## Accounts
| what | address |
|---|---|
| exchange | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| exchange's USDC | D89eHdfzPQLikMGv8WdQw8UxumVAfz2sS2eBxFeQYbgs |
| price relay, root | 79EEQnbNiFPvQ6nPNrd9zrKNKFtojxQs56JE5roQvFm6 |
| price program, root | ERctTViX8GKeuA5hwCjobTiicBvtNbuXWjN3u3sD4UUy |
| launcher settings | HbB3irgHxpdGvepwRYNjo73n9bxvsfjKpvec1JFKdV6R |
| launcher feed list | Gk8SyJ95uBN4746stiMNNeenqeprNaQNkJMrGz62YNHt |
| price set | RXSB8NMphU9QCx7rHKMfQT3soDQYKmBqqccjp7em5aG |
| SOL price | 8s4TvLCVavFQs8D93GfryEJXp53tFoazcAC7G5zfKyKZ |
| market SOL/USD | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme |
| market's record | 2VRYe4ouNvmQbdoKuTTYDD8UksWV2RvRCbrqfWfaEvWi |
| market's relay | FvY1EE1XkTtZHdpVfkHW66Qtp1rU1joMM7BwadGWVT2U |
| loss buffer | EvUjyjt23EQhHibEoGVnoaxywASuJk5EqCx66rTvdvSp |
| our receipt of the buffer | DfaA8yBmVFheLEXac9d6r1FRpuAVL8YNhGe3cGBovG9r |
| pool settings | 2gxWd1UZQcR3LK9RE1XWGheJzXFo33JdpVQ5b8579Qsr |
| pool account | EKHtANUNd8Z9CyiQqWEXDVkjNxz91Tt6csFBr9fEJBDa |
| our seat | HKNr86TJkUfUerUec92La7oEih3PAmiry94xaALJ6qSU |
| our seat's account | 4xk1CyVRUC77VYc1pKaANf6NAjEXe6KnBtbVHhC5kwSf |
| admin multisig's USDC | GLc4CWeo1cJqHSFsjfkSYEfnL5TYeRGdeYATi1fokfGR |
| money (USDC) | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |

## Every check
|  | part | what | on the chain | wanted |
|---|---|---|---|---|
| ok | programs | percolator: code | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf |
| ok | programs | percolator: length | 244752 | 244752 |
| ok | programs | percolator: runs from | DjVvNmc3sog1Uk1mEcSfk2BTq1aFWhgRVduPFnxaNBaj | DjVvNmc3sog1Uk1mEcSfk2BTq1aFWhgRVduPFnxaNBaj |
| ok | programs | percolator: upgrade key | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| ok | programs | risk_controller: code | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b |
| ok | programs | risk_controller: length | 188152 | 188152 |
| ok | programs | risk_controller: runs from | 8ZkqS7Ura7V9r3yp7CyAzoN8f9zymCQFEoBWk9Kdy7Md | 8ZkqS7Ura7V9r3yp7CyAzoN8f9zymCQFEoBWk9Kdy7Md |
| ok | programs | risk_controller: upgrade key | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| ok | programs | feed_relay: code | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b |
| ok | programs | feed_relay: length | 73864 | 73864 |
| ok | programs | feed_relay: runs from | GMbo358wvh9q3SSh9bNkghv7STzdTjk6y4vvbYhdWxAP | GMbo358wvh9q3SSh9bNkghv7STzdTjk6y4vvbYhdWxAP |
| ok | programs | feed_relay: upgrade key | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| ok | programs | launcher: code | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 |
| ok | programs | launcher: length | 72328 | 72328 |
| ok | programs | launcher: runs from | 95wC5hMG7h22R8nQRXyu2JShno52LK6oM7zc6D3NJMts | 95wC5hMG7h22R8nQRXyu2JShno52LK6oM7zc6D3NJMts |
| ok | programs | launcher: upgrade key | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| ok | programs | push_feed: code | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d |
| ok | programs | push_feed: length | 50496 | 50496 |
| ok | programs | push_feed: runs from | F5SQufxWNaoVuAXCEUW6U7qdu8pDnKcWM9WZNcbGZuvG | F5SQufxWNaoVuAXCEUW6U7qdu8pDnKcWM9WZNcbGZuvG |
| ok | programs | push_feed: upgrade key | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| ok | programs | insurance_module: code | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb |
| ok | programs | insurance_module: length | 46640 | 46640 |
| ok | programs | insurance_module: runs from | C4m1gugu7JXJu6wgNXLb7w8ExHmUDX7CnvfV47V82NtW | C4m1gugu7JXJu6wgNXLb7w8ExHmUDX7CnvfV47V82NtW |
| ok | programs | insurance_module: upgrade key | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE | FcVCEbmgNxWPbSqx26bCZrbnEmJEFCwk3vPEJqs8ikmE |
| ok | price relay | program | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT |
| ok | price relay | registrar | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | price relay | price program | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u |
| ok | price relay | price set | RXSB8NMphU9QCx7rHKMfQT3soDQYKmBqqccjp7em5aG | RXSB8NMphU9QCx7rHKMfQT3soDQYKmBqqccjp7em5aG |
| ok | price relay | risk controller | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 |
| ok | price relay | Pyth feeds let in | 0 | 0 |
| ok | price program | program | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u |
| ok | price program | admin | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | price program | guardian | 3pe4zx1kLMfrMPoWroxVf2u6sekju6uTCTbkKfuFetiH | 3pe4zx1kLMfrMPoWroxVf2u6sekju6uTCTbkKfuFetiH |
| ok | price program | pauser 1 | Fi3w3LsJrb8NY1NAWNYK3PMdMVvoL8bZnSov9YFw5AZW | Fi3w3LsJrb8NY1NAWNYK3PMdMVvoL8bZnSov9YFw5AZW |
| ok | price program | pauser 2 | GS5Xxjn5YfHMUFS1YEPWRX6pPSnUtGxDubM9sMx2ouL2 | GS5Xxjn5YfHMUFS1YEPWRX6pPSnUtGxDubM9sMx2ouL2 |
| ok | price program | both pausers armed | true | true |
| ok | price program | wait for new keys, slots | 216000 | 216000 |
| ok | price program | price sets | 1 | 1 |
| ok | price program | prices | 1 | 1 |
| ok | price set | program | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u |
| ok | price set | live keys | 3 | 3 |
| ok | price set | key 1 | 3Y54bZMHiRn9o6hhX4b6dhmKq31k5hF4cXJB2wdqzGr5 | 3Y54bZMHiRn9o6hhX4b6dhmKq31k5hF4cXJB2wdqzGr5 |
| ok | price set | key 2 | FoxFHL8YLEWDRgnM58wtn56hMZadvXtxHozu4oQuQRoA | FoxFHL8YLEWDRgnM58wtn56hMZadvXtxHozu4oQuQRoA |
| ok | price set | key 3 | HrdvZAqJWayeDxBE2C9CUUj76upqh7cPXPMnEJXoiC37 | HrdvZAqJWayeDxBE2C9CUUj76upqh7cPXPMnEJXoiC37 |
| ok | price set | k | 2 | 2 |
| ok | price set | maxAgeSlots | 75 | 75 |
| ok | price set | maxAgeSecs | 30 | 30 |
| ok | price set | maxFutureSecs | 10 | 10 |
| ok | price set | bandBps | 50 | 50 |
| ok | price set | confCapBps | 50 | 50 |
| ok | price set | live keys in the other places | 0 | 0 |
| ok | price set | change waiting | 0 | 0 |
| ok | SOL price | program | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u |
| ok | SOL price | price set | RXSB8NMphU9QCx7rHKMfQT3soDQYKmBqqccjp7em5aG | RXSB8NMphU9QCx7rHKMfQT3soDQYKmBqqccjp7em5aG |
| ok | SOL price | policy | 0707070707070707070707070707070707070707070707070707070707070707 | 0707070707070707070707070707070707070707070707070707070707070707 |
| ok | SOL price | unit | 0 | 0 |
| ok | SOL price | open interest at most, USD a side | 40 | 40 |
| ok | SOL price | paused | false | false |
| ok | SOL price | change waiting | 0 | 0 |
| ok | exchange | program | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | exchange | closed | true | true |
| ok | exchange | money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | exchange | markets | 1 | 1 |
| ok | launcher | owner | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | launcher | Core | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | launcher | exchange | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | launcher | money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | launcher | loss buffer program | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy |
| ok | launcher | relay | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT |
| ok | launcher | risk controller | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 |
| ok | launcher | oracle adapter (stand-in, no use) | MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr | MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr |
| ok | launcher | feed list | Gk8SyJ95uBN4746stiMNNeenqeprNaQNkJMrGz62YNHt | Gk8SyJ95uBN4746stiMNNeenqeprNaQNkJMrGz62YNHt |
| ok | launcher | fee to the owner, bps | 2000 | 2000 |
| ok | launcher | fee to the buffer, bps | 1600 | 1600 |
| ok | launcher | fee to the pool, bps | 4800 | 4800 |
| ok | launcher | wait before the buffer is paid out, slots | 4500 | 4500 |
| ok | launcher | markets | 1 | 1 |
| ok | market | program | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | market | exchange | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | market | price comes from | 615n3UnrPX6WaHGgePP1GsVUvkkvpoiP71QGkbGzgkWQ | 615n3UnrPX6WaHGgePP1GsVUvkkvpoiP71QGkbGzgkWQ |
| ok | market | runs | Active | Active |
| ok | market | imBps | 2000 | 2000 |
| ok | market | mmBps | 1000 | 1000 |
| ok | market | liqFeeBps | 50 | 50 |
| ok | market | tradeFeeBps | 10 | 10 |
| ok | market | maxMoveBps | 90 | 90 |
| ok | market | maxStaleness | 9000 | 9000 |
| ok | market | minMm | 1000 | 1000 |
| ok | market | fundingCfg | 1013309937633198080 | 1013309937633198080 |
| ok | market | cap in contracts, for good | 2985074 | 2000000 to 4500000 |
| ok | market | that cap at today's price, USD | 180.002947274 | 66.66666666666667 to 260 |
| ok | market | price, USD | 60.301 | 40 to 90 |
| ok | market | loss buffer belongs to | EvUjyjt23EQhHibEoGVnoaxywASuJk5EqCx66rTvdvSp | EvUjyjt23EQhHibEoGVnoaxywASuJk5EqCx66rTvdvSp |
| ok | market | loss buffer, USDC | 50.000000 | 50.000000 |
| ok | market | rent goes back to | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | market | creator | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | market | launcher | HbB3irgHxpdGvepwRYNjo73n9bxvsfjKpvec1JFKdV6R | HbB3irgHxpdGvepwRYNjo73n9bxvsfjKpvec1JFKdV6R |
| ok | market | relay: may halt | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | market | relay: price | 8s4TvLCVavFQs8D93GfryEJXp53tFoazcAC7G5zfKyKZ | 8s4TvLCVavFQs8D93GfryEJXp53tFoazcAC7G5zfKyKZ |
| ok | market | relay: halted | 0 | 0 |
| ok | pool | program | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 |
| ok | pool | takes money out | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | pool | changes limits | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | pool | lambdaBps | 10000 | 10000 |
| ok | pool | kinkBps | 5000 | 5000 |
| ok | pool | utilMaxBps | 200 | 200 |
| ok | pool | spreadBps | 100 | 100 |
| ok | pool | lLaunch | 200 | 200 |
| ok | pool | nFloorAtoms | 200000000 | 200000000 |
| ok | pool | money, USDC | 130.000000 | 130.000000 |
| ok | pool | account | EKHtANUNd8Z9CyiQqWEXDVkjNxz91Tt6csFBr9fEJBDa | EKHtANUNd8Z9CyiQqWEXDVkjNxz91Tt6csFBr9fEJBDa |
| ok | loss buffer | receipt belongs to | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | loss buffer | receipt is for | EvUjyjt23EQhHibEoGVnoaxywASuJk5EqCx66rTvdvSp | EvUjyjt23EQhHibEoGVnoaxywASuJk5EqCx66rTvdvSp |
| ok | loss buffer | right buffer | true | true |
| ok | loss buffer | our shares of it | 49999000 | 49999000 |
| ok | loss buffer | of these on their way out | 0 | 0 |
| ok | loss buffer | shares of others (1000 belong to nobody) | 1000 | 1000 |
| ok | our seat | belongs to | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | our seat | money, USDC | 20.000000 | 20.000000 |
| ok | our seat | keys that may trade | none | none |
| ok | exchange | USDC in the vault = pool + buffer + seat | 200.000000 | 200.000000 |
| ok | exchange | the vault: money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | exchange | the vault: belongs to | D89eHdfzPQLikMGv8WdQw8UxumVAfz2sS2eBxFeQYbgs | D89eHdfzPQLikMGv8WdQw8UxumVAfz2sS2eBxFeQYbgs |
| ok | exchange | the vault: others who may take from it or close it | 0 | 0 |
| ok | admin multisig's USDC | account: money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | admin multisig's USDC | account: belongs to | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn | 61RLAMbvMEQg3fBA5kpXrotARq3AbJoF9mGa8BLydPVn |
| ok | admin multisig's USDC | account: others who may take from it or close it | 0 | 0 |
| ok | admin multisig's USDC | left in it, USDC | 0.000000 | 0.000000 |
| ok | launcher | settings: program | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W |
| ok | launcher | feed list: program | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W |
| ok | market's record | program | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W | 3uNvC1ZRvMuQJgFAEysZSRrR9qFqnQ7M1ZRV9TRB5R3W |
| ok | market's relay | program | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT | 22hTKHrEp7a42MjKdcndFGk4xPybznjvRQ7nPgmQ6zfT |
| ok | loss buffer | program | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy |
| ok | loss buffer | receipt: program | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy | 9X6mpXwuCSDQSUj6NxMpeVhThxNB7NAwbAmce6Cr5sUy |
| ok | pool | account: program | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | our seat | program | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 |
| ok | our seat | account: program | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | our seat | record: program | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 | 3Bxf5W9QJ3S3ccXwyJtohjUr17MdduK3LQ3BfvWcWdm4 |
| ok | launcher | feeds in the list (none is needed) | 0 | 0 |
| ok | upgrade multisig | signatures | 2 | 2 |
| ok | upgrade multisig | waits, seconds | 12 | 12 |
| ok | upgrade multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | upgrade multisig | members | 8X7bZCiepzJ4ndanFV9QM25sgZs4Vn6Ke4UhWrm7aUtr 8YBaMBN1BKVSb2qVxU77HNW6Rrro6NFxfvdGse9staJT FEaae218VfWd83hUv45j2YtLFddW6xXEX7yyw7LSpZaC | 8X7bZCiepzJ4ndanFV9QM25sgZs4Vn6Ke4UhWrm7aUtr 8YBaMBN1BKVSb2qVxU77HNW6Rrro6NFxfvdGse9staJT FEaae218VfWd83hUv45j2YtLFddW6xXEX7yyw7LSpZaC |
| ok | upgrade multisig | others in it | 0 | 0 |
| ok | upgrade multisig | spending limits (money out without the other signatures) | none | none |
| ok | upgrade multisig | signed by somebody and not executed | nothing | nothing |
| ok | admin multisig | signatures | 2 | 2 |
| ok | admin multisig | waits, seconds | 0 | 0 |
| ok | admin multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | admin multisig | members | 8X7bZCiepzJ4ndanFV9QM25sgZs4Vn6Ke4UhWrm7aUtr 8YBaMBN1BKVSb2qVxU77HNW6Rrro6NFxfvdGse9staJT FEaae218VfWd83hUv45j2YtLFddW6xXEX7yyw7LSpZaC | 8X7bZCiepzJ4ndanFV9QM25sgZs4Vn6Ke4UhWrm7aUtr 8YBaMBN1BKVSb2qVxU77HNW6Rrro6NFxfvdGse9staJT FEaae218VfWd83hUv45j2YtLFddW6xXEX7yyw7LSpZaC |
| ok | admin multisig | others in it | 0 | 0 |
| ok | admin multisig | spending limits (money out without the other signatures) | none | none |
| ok | admin multisig | signed by somebody and not executed | nothing | nothing |
| ok | guardian multisig | signatures | 1 | 1 |
| ok | guardian multisig | waits, seconds | 0 | 0 |
| ok | guardian multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | guardian multisig | members | 8X7bZCiepzJ4ndanFV9QM25sgZs4Vn6Ke4UhWrm7aUtr 8YBaMBN1BKVSb2qVxU77HNW6Rrro6NFxfvdGse9staJT FEaae218VfWd83hUv45j2YtLFddW6xXEX7yyw7LSpZaC | 8X7bZCiepzJ4ndanFV9QM25sgZs4Vn6Ke4UhWrm7aUtr 8YBaMBN1BKVSb2qVxU77HNW6Rrro6NFxfvdGse9staJT FEaae218VfWd83hUv45j2YtLFddW6xXEX7yyw7LSpZaC |
| ok | guardian multisig | others in it | 0 | 0 |
| ok | guardian multisig | spending limits (money out without the other signatures) | none | none |
| ok | guardian multisig | signed by somebody and not executed | nothing | nothing |
| ok | price relay | pythPushProg | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT |
| ok | price relay | ownerPyth | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ |
| ok | launcher | minTradeFeeBps | 5 | 5 |
| ok | launcher | bufCooldown | 150 | 150 |
| ok | launcher | pythPushProg | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT | pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT |
| ok | launcher | feedOwners | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ 11111111111111111111111111111111 11111111111111111111111111111111 | rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ 11111111111111111111111111111111 11111111111111111111111111111111 |
| ok | launcher | betaGate | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | exchange | vault | D89eHdfzPQLikMGv8WdQw8UxumVAfz2sS2eBxFeQYbgs | D89eHdfzPQLikMGv8WdQw8UxumVAfz2sS2eBxFeQYbgs |
| ok | exchange | decimals | 6 | 6 |
| ok | market | rewardRecipient | 5qgdyPjr7FJgTYnWGmtQ312wQHs15VbDxHJPGnxydstf | 5qgdyPjr7FJgTYnWGmtQ312wQHs15VbDxHJPGnxydstf |
| ok | market | insuranceAuth | nothing | nothing |
| ok | market | maxFrontBps | 0 | 0 |
| ok | market's record | market | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme |
| ok | market's record | marketId | 1 | 1 |
| ok | market's record | oracleClass | 1 | 1 |
| ok | market's record | adapterCfg | FvY1EE1XkTtZHdpVfkHW66Qtp1rU1joMM7BwadGWVT2U | FvY1EE1XkTtZHdpVfkHW66Qtp1rU1joMM7BwadGWVT2U |
| ok | market's record | protocolBps | 2000 | 2000 |
| ok | market's record | bufferBps | 1600 | 1600 |
| ok | market's record | liquidityBps | 4800 | 4800 |
| ok | market's record | tradeFeeBps | 10 | 10 |
| ok | market's relay | sourceType | 4 | 4 |
| ok | market's relay | mode | 1 | 1 |
| ok | market's relay | percolator | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | market's relay | feed | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | market's relay | sourceOwner | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u | 7XHW3ot67pPhhxeg8mi6Vh5izkLXJvu2EbVwhxxPKR4u |
| ok | market's relay | sourceFeedId | 064859eeeec9fc11e3b280a5812b7157ba41c585174ac91c840f8bfd028e8fc9 | 064859eeeec9fc11e3b280a5812b7157ba41c585174ac91c840f8bfd028e8fc9 |
| ok | market's relay | market | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme |
| ok | market's relay | marketId | 1 | 1 |
| ok | market's relay | pdaBump | 255 | 255 |
| ok | market's relay | maxSourceAge | 150 | 150 |
| ok | market's relay | maxConfBps | 200 | 200 |
| ok | market's relay | ewmaAlphaBps | 0 | 0 |
| ok | market's relay | ewmaMaxDevBps | 0 | 0 |
| ok | market's relay | multBps | 10000 | 10000 |
| ok | market's relay | minFundDt | 25 | 25 |
| ok | market's relay | rootIdx | 0 | 0 |
| ok | pool | percolator | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | pool | dex | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | pool | market | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme |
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
| ok | pool | account: dex | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | pool | account: owner | Bg1xiPRzC7itDCexRfmETXC5VC7C9YJwi8wAjN19ZTcW | Bg1xiPRzC7itDCexRfmETXC5VC7C9YJwi8wAjN19ZTcW |
| ok | pool | a program that may trade for it | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | our seat | dex | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | our seat | owner | HKNr86TJkUfUerUec92La7oEih3PAmiry94xaALJ6qSU | HKNr86TJkUfUerUec92La7oEih3PAmiry94xaALJ6qSU |
| ok | our seat | a program that may trade for it | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | our seat | record: of | 4xk1CyVRUC77VYc1pKaANf6NAjEXe6KnBtbVHhC5kwSf | 4xk1CyVRUC77VYc1pKaANf6NAjEXe6KnBtbVHhC5kwSf |
| ok | our seat | record: at | 2gxWd1UZQcR3LK9RE1XWGheJzXFo33JdpVQ5b8579Qsr | 2gxWd1UZQcR3LK9RE1XWGheJzXFo33JdpVQ5b8579Qsr |
| ok | loss buffer | poolKind | 1 | 1 |
| ok | loss buffer | cooldownSlots | 150 | 150 |
| ok | loss buffer | withdrawDelaySlots | 4500 | 4500 |
| ok | loss buffer | percolator | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW | FuvCGBR5GLXJ7iBibMuzLCTN3MGX5q9Q5ihGH8uTgjyW |
| ok | loss buffer | dex | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd | EkQTLd23htNkx68nfRe561QrpgNUe7iVZ8KQVJDTESvd |
| ok | loss buffer | market | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme | AnxzHDZDvKARXtJEF9s8MzhGtHHDA9axg1cmnbA3rgme |
| ok | loss buffer | quoteMint | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | loss buffer | marketId | 1 | 1 |
| ok | our seat | rcfg | 2gxWd1UZQcR3LK9RE1XWGheJzXFo33JdpVQ5b8579Qsr | 2gxWd1UZQcR3LK9RE1XWGheJzXFo33JdpVQ5b8579Qsr |
| ok | our seat | portfolio | 4xk1CyVRUC77VYc1pKaANf6NAjEXe6KnBtbVHhC5kwSf | 4xk1CyVRUC77VYc1pKaANf6NAjEXe6KnBtbVHhC5kwSf |
| ok | set-up key | stands in no account of the set-up | nowhere | nowhere |
