# Set-up sheet: PRACTICE CHAIN

Chain DEr98vfEJLaptJ9k9bHoPfKR1BVuDZrsVjudBC1xNw8g. Plan f82b264a0971167e4e20d80f28918605b36c5b3811a6426ae608b9ecefb28739. Written 2026-12-30T10:00:34.606Z from the chain, final on both nodes.
**All 229 checks are right.** Spent by the set-up key: 1.891524 SOL.

## Roles
| role | address | who | what it can do | can it be given to another later? |
|---|---|---|---|---|
| Upgrade key of all six programs | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | upgrade multisig, 2 of 3, waits 12 s | replaces any program, so also takes any money | yes, by itself |
| Price admin (price program) | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | admin multisig, 2 of 3, no wait | announces a new price key (waits), raises the cap (waits), lowers it at once | NEVER |
| Guardian (price program) | Fpj6yFwCe2v14PLTCSXgGqWMUjpYcz2i9Lzpn6sHZhyj | guardian multisig, 1 of 3, no wait | pauses the price, takes a price key out, stops an announced change, lowers the cap; makes no price | NEVER |
| Pauser 1 / pauser 2 | 44S9JLnBjNjv2awZ2wuR2pMKGCPTk2GEUc4TB4gD6C7U / Gbwz1korRTVPLKbWsjxY4XkEa2YcPuYyk94F3RQKKUuX | one key each | pauses the price once, then is spent until the guardian arms it again | yes, by the guardian |
| Price keys | FtSCimFfwJmAKp6fge2fTomhR8LHeFR1qAUMyZ9SL2vT / Bqhe3CP5pebxFZM3v5J7GA83y6AK9z5hLmrBdk5CUUhf / BhCCUvLWZ8HXMWwoSH4vxrca1jD1dyZrhxWTq762sxff | one key each, 2 must agree | make the price and sign orders | yes, by admin (waits) and guardian |
| Registrar (price relay) | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | admin multisig, 2 of 3, no wait | names the price set for new markets, lets Pyth feeds in | NEVER |
| Who can halt this market's price | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | admin multisig, 2 of 3, no wait | halts and starts the market's relay | NEVER for this market |
| Owner of the launcher | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | admin multisig, 2 of 3, no wait | gets a fifth of the trading fees | NEVER for this launcher |
| Creator of the market; pool; loss buffer; our seat | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | admin multisig, 2 of 3, no wait | takes pool, buffer and seat out, changes the pool's limits | NEVER |
| Set-up key | 5oGEVhCTk7dzYLyUv4JCNjfzGEZNHB5oZ9Tp9geCHBno | one key on the computer that ran this | nothing any more: it stands in no account. Send its rest of SOL away | - |

## Programs
| program | address | sha256 | bytes |
|---|---|---|---|
| percolator | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf | 244752 |
| risk_controller | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b | 188152 |
| feed_relay | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b | 73864 |
| launcher | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 | 72328 |
| push_feed | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d | 50496 |
| insurance_module | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb | 46640 |

## Multisigs
Money and roles belong to the **vault**. Never send money to the multisig's own address.

| multisig | its address | its vault |
|---|---|---|
| upgrade | J4zeWQHK6PHaiiKbphat7w8MLeqsAxvSGboXspkVLvvB | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| admin | 7erhDFsKAhdYtGAZ3fcjUcWk3UuENBmJnpssFETFNVbo | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| guardian | 2uNddiKoAJ1fgz7Svt6ADkxTqhu6agMgAza9ouyUmBRk | Fpj6yFwCe2v14PLTCSXgGqWMUjpYcz2i9Lzpn6sHZhyj |

## The price robots
All three get the same file, robots.settings.json, sha256 e375e2e9e8464d95b70d43ba0f8799a406cf3491d4ef930beefcd5b12c217593; the price carries their rule 535fa38d32e13ad2f698a8760bc32f2b0e2e019cc9e061538b498ee711308e6a, unit -6. Measured on 2026-12-30 for 48 h: 2 s behind the exchanges (invented for the rehearsal, measured by nobody); the pool's spread is 100 bps for ever.

## Accounts
| what | address |
|---|---|
| exchange | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| exchange's USDC | 3iu4hSzUo9jnDhUaCG7v3PGG4aw3sWZwuNxYxt4vETB1 |
| price relay, root | 7TDmT63TSSapNAUo8SAWCNHGSfQWhf4GXQMMuuWCep8t |
| price program, root | AvKdxTzcSzfQcCgQqBaCBEetiiXQ7fKw5ewieTAXYrH3 |
| launcher settings | 9ho847ZWU8xvvigvSEid8MmSFWgBPHKPvUfGhFTw18ir |
| launcher feed list | 2nmMZ6i7V5iVxKhVvL1iWy1PU6FfFJx3t2kRXQaDof2N |
| price set | HdqUHiDDwufiFjzx3eUUdHicHKDX4tBCVsF9fiXVEsFU |
| SOL price | 8wm1MvWfcvAjU9D6eA7LSPTxfoy9w3GtvgC5EcTWP36z |
| market SOL/USD | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c |
| market's record | 7HKsxUXsKHDZtQLHai7oHrs6tYnZEbqifTJmpVg8rM9w |
| market's relay | 9BsTYMVv4gvmakWAvk9dKexjBgL9cjjpLmVz3ZEK5N4k |
| loss buffer | gGGKLXPU3DqpfHKDfUQ3nQ5VeUZyaMeteyBJAvJKsEu |
| our receipt of the buffer | FNCtcdiJScM2tnNQXmzqQPd4C3KUiuyjB2NHxxpfoKXj |
| pool settings | 8wTGFt3t2xusdPkjd9sqEd33WEw6avdRkqBPhiPFq7Uc |
| pool account | BQGXWSBp4pVWr4z9SScZpgy3BWN2pWiNKG2ucaWRQ4b2 |
| our seat | Hknt9T1P8TdcLtfC8hdw1dFqcyn8UdVCjFwdHt1F2jKn |
| our seat's account | GwydbhfdaugZPyAw5qpHigu9mVPcivmqfpZWW7rkA8qd |
| admin multisig's USDC | FSbnq1TUNB1gwsVP2U9a3AxVxs9F2yNupveF396hNfEE |
| money (USDC) | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |

## Every check
|  | part | what | on the chain | wanted |
|---|---|---|---|---|
| ok | programs | percolator: code | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf | baf7946f841d16ef6936db719108dbecc234e80d14ac3ab33e925c353682decf |
| ok | programs | percolator: length | 244752 | 244752 |
| ok | programs | percolator: runs from | tVdyEaZXgWNfomNF5kDc6mobFuCtsWxiHe5bQuX3LZD | tVdyEaZXgWNfomNF5kDc6mobFuCtsWxiHe5bQuX3LZD |
| ok | programs | percolator: upgrade key | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| ok | programs | risk_controller: code | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b | 6974447d6d1604093e1a0affbfd5f495feacbe3f9422afcf7dc57ef842978d1b |
| ok | programs | risk_controller: length | 188152 | 188152 |
| ok | programs | risk_controller: runs from | GgAjz4C6C5oW8ZWTam75oKfDnXrabRvL4RRYd7hZsNi5 | GgAjz4C6C5oW8ZWTam75oKfDnXrabRvL4RRYd7hZsNi5 |
| ok | programs | risk_controller: upgrade key | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| ok | programs | feed_relay: code | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b | 7047de28854eb390df9fabfb159d362a3fcba330fef5c8fd0661b941f5c1575b |
| ok | programs | feed_relay: length | 73864 | 73864 |
| ok | programs | feed_relay: runs from | 4xubLFoJuHFhMgafeichEAGoQAmAK9562VAfv5oVKyv4 | 4xubLFoJuHFhMgafeichEAGoQAmAK9562VAfv5oVKyv4 |
| ok | programs | feed_relay: upgrade key | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| ok | programs | launcher: code | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 | 3d3419e8ba7348eacf6fcf26c1e99099c0001286199b1504e39457d6d3e18410 |
| ok | programs | launcher: length | 72328 | 72328 |
| ok | programs | launcher: runs from | 7WqupDTHUHo9KCQQB2dsekA8FwU8wgHp5Xz8vCJhmTTC | 7WqupDTHUHo9KCQQB2dsekA8FwU8wgHp5Xz8vCJhmTTC |
| ok | programs | launcher: upgrade key | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| ok | programs | push_feed: code | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d | f93d7ae600bceaf63e6f830150be1b9c944dbd6f9ef815efa7451e195eeafa2d |
| ok | programs | push_feed: length | 50496 | 50496 |
| ok | programs | push_feed: runs from | DRgfVAG3JTT9R9iikZmQmx5y5udBHVpHfWgEkQbZBFqo | DRgfVAG3JTT9R9iikZmQmx5y5udBHVpHfWgEkQbZBFqo |
| ok | programs | push_feed: upgrade key | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| ok | programs | insurance_module: code | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb | 9c4d01fa3585b64f334c6bffa59105fbedf78e4e9278c44e01e4fc8e405a7cdb |
| ok | programs | insurance_module: length | 46640 | 46640 |
| ok | programs | insurance_module: runs from | 5P49PvtQeDT4AQTSCxtGeEnVykcRQBoo7oQoZfA9k9FD | 5P49PvtQeDT4AQTSCxtGeEnVykcRQBoo7oQoZfA9k9FD |
| ok | programs | insurance_module: upgrade key | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj | 8SVp9r4tjStRY1r1QAbhZ3BEooQdfwN9LTp9whb3TcBj |
| ok | price relay | program | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B |
| ok | price relay | registrar | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | price relay | price program | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f |
| ok | price relay | price set | HdqUHiDDwufiFjzx3eUUdHicHKDX4tBCVsF9fiXVEsFU | HdqUHiDDwufiFjzx3eUUdHicHKDX4tBCVsF9fiXVEsFU |
| ok | price relay | risk controller | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ |
| ok | price relay | Pyth feeds let in | 0 | 0 |
| ok | price program | program | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f |
| ok | price program | admin | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | price program | guardian | Fpj6yFwCe2v14PLTCSXgGqWMUjpYcz2i9Lzpn6sHZhyj | Fpj6yFwCe2v14PLTCSXgGqWMUjpYcz2i9Lzpn6sHZhyj |
| ok | price program | pauser 1 | 44S9JLnBjNjv2awZ2wuR2pMKGCPTk2GEUc4TB4gD6C7U | 44S9JLnBjNjv2awZ2wuR2pMKGCPTk2GEUc4TB4gD6C7U |
| ok | price program | pauser 2 | Gbwz1korRTVPLKbWsjxY4XkEa2YcPuYyk94F3RQKKUuX | Gbwz1korRTVPLKbWsjxY4XkEa2YcPuYyk94F3RQKKUuX |
| ok | price program | both pausers armed | true | true |
| ok | price program | wait for new keys, slots | 216000 | 216000 |
| ok | price program | price sets | 1 | 1 |
| ok | price program | prices | 1 | 1 |
| ok | price set | program | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f |
| ok | price set | live keys | 3 | 3 |
| ok | price set | key 1 | FtSCimFfwJmAKp6fge2fTomhR8LHeFR1qAUMyZ9SL2vT | FtSCimFfwJmAKp6fge2fTomhR8LHeFR1qAUMyZ9SL2vT |
| ok | price set | key 2 | Bqhe3CP5pebxFZM3v5J7GA83y6AK9z5hLmrBdk5CUUhf | Bqhe3CP5pebxFZM3v5J7GA83y6AK9z5hLmrBdk5CUUhf |
| ok | price set | key 3 | BhCCUvLWZ8HXMWwoSH4vxrca1jD1dyZrhxWTq762sxff | BhCCUvLWZ8HXMWwoSH4vxrca1jD1dyZrhxWTq762sxff |
| ok | price set | k | 2 | 2 |
| ok | price set | maxAgeSlots | 75 | 75 |
| ok | price set | maxAgeSecs | 30 | 30 |
| ok | price set | maxFutureSecs | 10 | 10 |
| ok | price set | bandBps | 100 | 100 |
| ok | price set | confCapBps | 100 | 100 |
| ok | price set | live keys in the other places | 0 | 0 |
| ok | price set | change waiting | 0 | 0 |
| ok | price set | would the robots run on it? (their own check) | yes | yes |
| ok | SOL price | program | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f |
| ok | SOL price | price set | HdqUHiDDwufiFjzx3eUUdHicHKDX4tBCVsF9fiXVEsFU | HdqUHiDDwufiFjzx3eUUdHicHKDX4tBCVsF9fiXVEsFU |
| ok | SOL price | policy | 535fa38d32e13ad2f698a8760bc32f2b0e2e019cc9e061538b498ee711308e6a | 535fa38d32e13ad2f698a8760bc32f2b0e2e019cc9e061538b498ee711308e6a |
| ok | SOL price | unit | -6 | -6 |
| ok | SOL price | open interest at most, USD a side | 40 | 40 |
| ok | SOL price | paused | false | false |
| ok | SOL price | change waiting | 0 | 0 |
| ok | exchange | program | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | exchange | closed | true | true |
| ok | exchange | money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | exchange | markets | 1 | 1 |
| ok | launcher | owner | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | launcher | Core | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | launcher | exchange | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | launcher | money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | launcher | loss buffer program | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB |
| ok | launcher | relay | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B |
| ok | launcher | risk controller | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ |
| ok | launcher | oracle adapter (stand-in, no use) | MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr | MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr |
| ok | launcher | feed list | 2nmMZ6i7V5iVxKhVvL1iWy1PU6FfFJx3t2kRXQaDof2N | 2nmMZ6i7V5iVxKhVvL1iWy1PU6FfFJx3t2kRXQaDof2N |
| ok | launcher | fee to the owner, bps | 2000 | 2000 |
| ok | launcher | fee to the buffer, bps | 1600 | 1600 |
| ok | launcher | fee to the pool, bps | 4800 | 4800 |
| ok | launcher | wait before the buffer is paid out, slots | 4500 | 4500 |
| ok | launcher | markets | 1 | 1 |
| ok | market | program | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | market | exchange | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | market | price comes from | CGRHEpzEFeah52bFxMKAyf4bYkPtATQxYrkWBMEhm4vd | CGRHEpzEFeah52bFxMKAyf4bYkPtATQxYrkWBMEhm4vd |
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
| ok | market | that cap at today's price, USD | 179.9999622 | 66.66666666666667 to 260 |
| ok | market | price, USD | 60.3 | 40 to 90 |
| ok | market | loss buffer belongs to | gGGKLXPU3DqpfHKDfUQ3nQ5VeUZyaMeteyBJAvJKsEu | gGGKLXPU3DqpfHKDfUQ3nQ5VeUZyaMeteyBJAvJKsEu |
| ok | market | loss buffer, USDC | 50.000000 | 50.000000 |
| ok | market | rent goes back to | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | market | creator | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | market | launcher | 9ho847ZWU8xvvigvSEid8MmSFWgBPHKPvUfGhFTw18ir | 9ho847ZWU8xvvigvSEid8MmSFWgBPHKPvUfGhFTw18ir |
| ok | market | relay: may halt | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | market | relay: price | 8wm1MvWfcvAjU9D6eA7LSPTxfoy9w3GtvgC5EcTWP36z | 8wm1MvWfcvAjU9D6eA7LSPTxfoy9w3GtvgC5EcTWP36z |
| ok | market | relay: halted | 0 | 0 |
| ok | pool | program | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ |
| ok | pool | takes money out | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | pool | changes limits | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | pool | lambdaBps | 10000 | 10000 |
| ok | pool | kinkBps | 5000 | 5000 |
| ok | pool | utilMaxBps | 200 | 200 |
| ok | pool | spreadBps | 100 | 100 |
| ok | pool | lLaunch | 200 | 200 |
| ok | pool | nFloorAtoms | 200000000 | 200000000 |
| ok | pool | money, USDC | 130.000000 | 130.000000 |
| ok | pool | account | BQGXWSBp4pVWr4z9SScZpgy3BWN2pWiNKG2ucaWRQ4b2 | BQGXWSBp4pVWr4z9SScZpgy3BWN2pWiNKG2ucaWRQ4b2 |
| ok | loss buffer | receipt belongs to | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | loss buffer | receipt is for | gGGKLXPU3DqpfHKDfUQ3nQ5VeUZyaMeteyBJAvJKsEu | gGGKLXPU3DqpfHKDfUQ3nQ5VeUZyaMeteyBJAvJKsEu |
| ok | loss buffer | right buffer | true | true |
| ok | loss buffer | our shares of it | 49999000 | 49999000 |
| ok | loss buffer | of these on their way out | 0 | 0 |
| ok | loss buffer | shares of others (1000 belong to nobody) | 1000 | 1000 |
| ok | our seat | belongs to | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | our seat | money, USDC | 20.000000 | 20.000000 |
| ok | our seat | keys that may trade | none | none |
| ok | exchange | USDC in the vault = pool + buffer + seat | 200.000000 | 200.000000 |
| ok | exchange | the vault: money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | exchange | the vault: belongs to | 3iu4hSzUo9jnDhUaCG7v3PGG4aw3sWZwuNxYxt4vETB1 | 3iu4hSzUo9jnDhUaCG7v3PGG4aw3sWZwuNxYxt4vETB1 |
| ok | exchange | the vault: others who may take from it or close it | 0 | 0 |
| ok | admin multisig's USDC | account: money | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | admin multisig's USDC | account: belongs to | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx | 2shrXYrAgme8kvCTVwKatWwxDyPzyzUPEcaaRfCdWDqx |
| ok | admin multisig's USDC | account: others who may take from it or close it | 0 | 0 |
| ok | admin multisig's USDC | left in it, USDC | 0.000000 | 0.000000 |
| ok | launcher | settings: program | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj |
| ok | launcher | feed list: program | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj |
| ok | market's record | program | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj | 6Ncyw73gYp6uGDUCaNRKdP6v36DHgiqF3PSBGuCSenSj |
| ok | market's relay | program | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B | Apc2Srfhb8TUrRr9HDwZZZsyoMBgrbfLo9TwFPmQMs3B |
| ok | loss buffer | program | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB |
| ok | loss buffer | receipt: program | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB | 7S1yUumQKD5sJZ513JXZUmwTkjGd7gMeQE5faiQfqhJB |
| ok | pool | account: program | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | our seat | program | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ |
| ok | our seat | account: program | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | our seat | record: program | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ | DJikmx7eRunbE82PnjUo16ZjceaQZBjbkffLWSAx4paQ |
| ok | launcher | feeds in the list (none is needed) | 0 | 0 |
| ok | upgrade multisig | signatures | 2 | 2 |
| ok | upgrade multisig | waits, seconds | 12 | 12 |
| ok | upgrade multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | upgrade multisig | members | 4Ew8FmfFtVURHBaTgfnyz3wrWNFwDZrEJMP1aztUeEEW FZc7TbpH51TtgRywCnWLpZ7R3hUiBvMANrSaF1KSF7D4 LqbdLT7ZJHFNwfsLrniP2iV1MqBdGYWZbrT9NxxfBHa | 4Ew8FmfFtVURHBaTgfnyz3wrWNFwDZrEJMP1aztUeEEW FZc7TbpH51TtgRywCnWLpZ7R3hUiBvMANrSaF1KSF7D4 LqbdLT7ZJHFNwfsLrniP2iV1MqBdGYWZbrT9NxxfBHa |
| ok | upgrade multisig | others in it | 0 | 0 |
| ok | upgrade multisig | spending limits (money out without the other signatures) | none | none |
| ok | upgrade multisig | signed by somebody and not executed | nothing | nothing |
| ok | admin multisig | signatures | 2 | 2 |
| ok | admin multisig | waits, seconds | 0 | 0 |
| ok | admin multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | admin multisig | members | 4Ew8FmfFtVURHBaTgfnyz3wrWNFwDZrEJMP1aztUeEEW FZc7TbpH51TtgRywCnWLpZ7R3hUiBvMANrSaF1KSF7D4 LqbdLT7ZJHFNwfsLrniP2iV1MqBdGYWZbrT9NxxfBHa | 4Ew8FmfFtVURHBaTgfnyz3wrWNFwDZrEJMP1aztUeEEW FZc7TbpH51TtgRywCnWLpZ7R3hUiBvMANrSaF1KSF7D4 LqbdLT7ZJHFNwfsLrniP2iV1MqBdGYWZbrT9NxxfBHa |
| ok | admin multisig | others in it | 0 | 0 |
| ok | admin multisig | spending limits (money out without the other signatures) | none | none |
| ok | admin multisig | signed by somebody and not executed | nothing | nothing |
| ok | guardian multisig | signatures | 1 | 1 |
| ok | guardian multisig | waits, seconds | 0 | 0 |
| ok | guardian multisig | nobody can change it alone | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | guardian multisig | members | 4Ew8FmfFtVURHBaTgfnyz3wrWNFwDZrEJMP1aztUeEEW FZc7TbpH51TtgRywCnWLpZ7R3hUiBvMANrSaF1KSF7D4 LqbdLT7ZJHFNwfsLrniP2iV1MqBdGYWZbrT9NxxfBHa | 4Ew8FmfFtVURHBaTgfnyz3wrWNFwDZrEJMP1aztUeEEW FZc7TbpH51TtgRywCnWLpZ7R3hUiBvMANrSaF1KSF7D4 LqbdLT7ZJHFNwfsLrniP2iV1MqBdGYWZbrT9NxxfBHa |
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
| ok | exchange | vault | 3iu4hSzUo9jnDhUaCG7v3PGG4aw3sWZwuNxYxt4vETB1 | 3iu4hSzUo9jnDhUaCG7v3PGG4aw3sWZwuNxYxt4vETB1 |
| ok | exchange | decimals | 6 | 6 |
| ok | market | rewardRecipient | EMdXkDTvS2W67g9qTzpQJUAuJLX8s5eKkj2e2APpryad | EMdXkDTvS2W67g9qTzpQJUAuJLX8s5eKkj2e2APpryad |
| ok | market | insuranceAuth | nothing | nothing |
| ok | market | maxFrontBps | 0 | 0 |
| ok | market's record | market | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c |
| ok | market's record | marketId | 1 | 1 |
| ok | market's record | oracleClass | 1 | 1 |
| ok | market's record | adapterCfg | 9BsTYMVv4gvmakWAvk9dKexjBgL9cjjpLmVz3ZEK5N4k | 9BsTYMVv4gvmakWAvk9dKexjBgL9cjjpLmVz3ZEK5N4k |
| ok | market's record | protocolBps | 2000 | 2000 |
| ok | market's record | bufferBps | 1600 | 1600 |
| ok | market's record | liquidityBps | 4800 | 4800 |
| ok | market's record | tradeFeeBps | 10 | 10 |
| ok | market's relay | sourceType | 4 | 4 |
| ok | market's relay | mode | 1 | 1 |
| ok | market's relay | percolator | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | market's relay | feed | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | market's relay | sourceOwner | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f | 87moaj3yJB256xT26kZMVWcCs7SP2zrzB7i6WsdDh38f |
| ok | market's relay | sourceFeedId | f72ab4a8c33ab4b70330f7594c370b9cef76a97e8605c5f5a1ad2d14faca3a17 | f72ab4a8c33ab4b70330f7594c370b9cef76a97e8605c5f5a1ad2d14faca3a17 |
| ok | market's relay | market | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c |
| ok | market's relay | marketId | 1 | 1 |
| ok | market's relay | pdaBump | 253 | 253 |
| ok | market's relay | maxSourceAge | 150 | 150 |
| ok | market's relay | maxConfBps | 200 | 200 |
| ok | market's relay | ewmaAlphaBps | 0 | 0 |
| ok | market's relay | ewmaMaxDevBps | 0 | 0 |
| ok | market's relay | multBps | 10000 | 10000 |
| ok | market's relay | minFundDt | 25 | 25 |
| ok | market's relay | rootIdx | 0 | 0 |
| ok | pool | percolator | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | pool | dex | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | pool | market | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c |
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
| ok | pool | account: dex | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | pool | account: owner | DmEpsTXWrwYFvZZ7WrM3YgHizdubrwf7x34LRtF63JZx | DmEpsTXWrwYFvZZ7WrM3YgHizdubrwf7x34LRtF63JZx |
| ok | pool | a program that may trade for it | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | our seat | dex | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | our seat | owner | Hknt9T1P8TdcLtfC8hdw1dFqcyn8UdVCjFwdHt1F2jKn | Hknt9T1P8TdcLtfC8hdw1dFqcyn8UdVCjFwdHt1F2jKn |
| ok | our seat | a program that may trade for it | 11111111111111111111111111111111 | 11111111111111111111111111111111 |
| ok | our seat | record: of | GwydbhfdaugZPyAw5qpHigu9mVPcivmqfpZWW7rkA8qd | GwydbhfdaugZPyAw5qpHigu9mVPcivmqfpZWW7rkA8qd |
| ok | our seat | record: at | 8wTGFt3t2xusdPkjd9sqEd33WEw6avdRkqBPhiPFq7Uc | 8wTGFt3t2xusdPkjd9sqEd33WEw6avdRkqBPhiPFq7Uc |
| ok | loss buffer | poolKind | 1 | 1 |
| ok | loss buffer | cooldownSlots | 150 | 150 |
| ok | loss buffer | withdrawDelaySlots | 4500 | 4500 |
| ok | loss buffer | percolator | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 | 2d8kMUfZpQha9URU8qMhbjFAAudZ9GZZ9oyzEY38Ndd7 |
| ok | loss buffer | dex | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy | 6bS35NsDpxME6fyodTHTxYaVEjQqXwJJrEcvtWyPAfWy |
| ok | loss buffer | market | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c | 7gRk7SZVVuiGooBGjKwGDkGo5rNpWThgwxSRBTPTgq5c |
| ok | loss buffer | quoteMint | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v | EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v |
| ok | loss buffer | marketId | 1 | 1 |
| ok | our seat | rcfg | 8wTGFt3t2xusdPkjd9sqEd33WEw6avdRkqBPhiPFq7Uc | 8wTGFt3t2xusdPkjd9sqEd33WEw6avdRkqBPhiPFq7Uc |
| ok | our seat | portfolio | GwydbhfdaugZPyAw5qpHigu9mVPcivmqfpZWW7rkA8qd | GwydbhfdaugZPyAw5qpHigu9mVPcivmqfpZWW7rkA8qd |
| ok | set-up key | stands in no account of the set-up | nowhere | nowhere |
