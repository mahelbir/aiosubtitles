# Sync helper tiers: own-split (2026-12-03)

## Run

- Sync metrics: v2. Sync metrics SHA-256: 944a736df6dd179fd9b9c0a67f4b253cffdc61e02dac3d6223242ecb2550d831
- Corpus index SHA-256: 34193d0d9598dcc8fedd675d16baffac2b283770056377db234e1fc745128fbe
- Case SHA-256: E16 30e31d7193c92f1d2d0986339a39f8e91c370b5ede89ecaadde4e503fce3030e, E17 f012d944d1de398351c16c86db41322b8107ae4745b6db9a4934274a75c448a1, V01 bb1e1c2a1ae49ee7316bb75b4ee609d0bbb00b45ef57b3f97a0d8b5602a6b80c, V04 48895f4758824f36f0ff77e3e7b988ee803d434376649500b68cfb9ab6d89b21, V06 480d50a715a78b93d4116231005f102423282808ac2eeba83ec7b372628dacd2, V08 47ebcdd4b83ca01b9dbc9ec15a7a3c0dc01866ef2757368d043c326613f9cc6c, V13 f37fe85732fb169746dd32eca21f5d6d6d879b91131b8f3d1257fc295b153f82, V15 4a6c0bc467f16f5d695e6ee8c8457aa8c3ee5cb42aff3e4f7a36e184c77cac53, V19 a6bcedce17c770829220709973798728999df5d3f5b04374ae9cfc5878543dac, V41 793e74c9de9cb60b546d239a30482de90a42acae8f6fe053a6cc47ccb8a8bf6c, V21 449df0826d7011a9f1647b0d4eff25319d8d09944774674d403b725a0d4d1ea3, V25 e32c45efc136aed953c722c7eafd7f61a8cda4850ea8240a1b45d3d8cb9ce421
- Code: eval source tree 9ee82f2d7a3bf70b5b361c8a2c86b5ee1ab40932, subtitle-core source tree abc45b2f39ca33c85ad1e56953c3a8c5859ce952, sync engine source tree 4e043157114ea02a0e66f35c8e8bec610f7b425c
- Uncommitted source changes: no
- Helper dataset manifest SHA-256: e8ccea6aae6c8f1c2f5b71fa2cfc8bf75504f1c346377c86fced24b37d5edd87
- Engine: own-split.
- Runs: 1.

## Helper tier chain (sync metrics v2 §6)

| Tier | Jobs | Synced | Confident-wrong | Confident-wrong share | Added | Passed-audit jobs | Passed-audit synced | Passed-audit confident-wrong | Passed-audit confident-wrong share | Passed-audit added | Ships |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| exact-name | 34 | 14 | 0 | 0.000 | 14 | 10 | 1 | 0 | 0.000 | 1 | yes |
| consensus (m 1) | 184 | 43 | 43 | 1.000 | 0 | 57 | 25 | 25 | 1.000 | 0 | no |
| consensus (m 2) | 97 | 11 | 11 | 1.000 | 0 | 41 | 11 | 11 | 1.000 | 0 | no |
| consensus (m 3) | 97 | 11 | 11 | 1.000 | 0 | 41 | 11 | 11 | 1.000 | 0 | no |

Exact release name: ships.
Strict consensus: does not ship.

## Each tier alone (sync metrics v2 §6.8)

These rows decide nothing.

| Tier | Jobs | Synced | Confident-wrong | Confident-wrong share | Added | Passed-audit jobs | Passed-audit synced | Passed-audit confident-wrong | Passed-audit confident-wrong share | Passed-audit added |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| exact-name | 34 | 14 | 0 | 0.000 | 14 | 10 | 1 | 0 | 0.000 | 1 |
| consensus (m 1) | 214 | 58 | 57 | 0.983 | 1 | 65 | 29 | 28 | 0.966 | 1 |

| Mode | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| fits-text | 95 | 92927 | 0.784 | 0.562 | 125 | 764 | 0.083 | 0.674 | 30 | 0 (0.000) | 0 |

## Cross-language fit thresholds (sync metrics v2 §5)

| Threshold set | Accepted | Changed fields | Synced | Synced share | Confident-wrong | Confident-wrong share |
| --- | --- | --- | --- | --- | --- | --- |
| coverage 0.8, cost 2, p90 350 ms |  | 3 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.8, cost 2, p90 500 ms |  | 2 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.8, cost 2, p90 750 ms |  | 3 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.8, cost 2.35, p90 350 ms |  | 2 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.8, cost 2.35, p90 500 ms |  | 1 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.8, cost 2.35, p90 750 ms |  | 2 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.8, cost 2.7, p90 350 ms |  | 3 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.8, cost 2.7, p90 500 ms |  | 2 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.8, cost 2.7, p90 750 ms |  | 3 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.84, cost 2, p90 350 ms |  | 2 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.84, cost 2, p90 500 ms |  | 1 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.84, cost 2, p90 750 ms |  | 2 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.84, cost 2.35, p90 350 ms |  | 1 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.84, cost 2.35, p90 500 ms |  | 0 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.84, cost 2.35, p90 750 ms |  | 1 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.84, cost 2.7, p90 350 ms |  | 2 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.84, cost 2.7, p90 500 ms |  | 1 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.84, cost 2.7, p90 750 ms |  | 2 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.88, cost 2, p90 350 ms |  | 3 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.88, cost 2, p90 500 ms |  | 2 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.88, cost 2, p90 750 ms |  | 3 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.88, cost 2.35, p90 350 ms |  | 2 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.88, cost 2.35, p90 500 ms |  | 1 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.88, cost 2.35, p90 750 ms |  | 2 | 103 | 0.422 | 89 | 0.864 |
| coverage 0.88, cost 2.7, p90 350 ms |  | 3 | 46 | 0.189 | 34 | 0.739 |
| coverage 0.88, cost 2.7, p90 500 ms |  | 2 | 71 | 0.291 | 57 | 0.803 |
| coverage 0.88, cost 2.7, p90 750 ms |  | 3 | 103 | 0.422 | 89 | 0.864 |

Accepted cross-language set: none, no set keeps confident-wrong at or below 2 %; the shipped set applies.

## Download cap (sync metrics v2 §7)

| Helper files | Exact name ships | Consensus ships at | Matches 10 files |
| --- | --- | --- | --- |
| 3 | yes | m 3 | no |
| 5 | yes | m 3 | no |
| 10 | yes | — | yes |

Download cap: 10 helper files.

## Time-family sensitivity (sync metrics v2 §8)

Strict consensus with a start tolerance of 100 ms and a matched cue share of 0.8; it decides nothing.

| Tier | Jobs | Synced | Confident-wrong | Added | Passed-audit jobs | Passed-audit synced | Passed-audit confident-wrong | Passed-audit added |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| consensus (m 1) | 193 | 48 | 48 | 0 | 62 | 30 | 30 | 0 |
| consensus (m 2) | 106 | 16 | 16 | 0 | 46 | 16 | 16 | 0 |
| consensus (m 3) | 67 | 6 | 6 | 0 | 7 | 6 | 6 | 0 |

## Failed gates (sync metrics v2 §8)

Unsynced jobs per video and per failed gate, on each tier's chain domain; they decide nothing.

| Video | Tier | Unsynced | dialogue-length | activity-final | peak-margin | coverage | mean-group-cost | slices | residual-p90 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E16 | exact-name | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 6 |
| V06 | exact-name | 11 | 1 | 1 | 1 | 10 | 0 | 11 | 9 |
| V08 | exact-name | 3 | 1 | 3 | 2 | 3 | 1 | 3 | 3 |
| E17 | consensus (m 1) | 1 | 0 | 0 | 0 | 0 | 0 | 0 | 1 |
| V04 | consensus (m 1) | 29 | 0 | 7 | 6 | 11 | 0 | 11 | 29 |
| V15 | consensus (m 1) | 56 | 0 | 1 | 0 | 56 | 0 | 56 | 42 |
| V19 | consensus (m 1) | 53 | 0 | 19 | 0 | 21 | 0 | 21 | 44 |
| V41 | consensus (m 1) | 2 | 0 | 0 | 0 | 0 | 0 | 0 | 2 |

## Hashless key check (sync metrics v2 §8)

The player-request dataset holds no stream with both a torrent title and a file name, so the hashless key check cannot run.

## Engine failures

- Engine failures, threshold run: 0 of 244 jobs.
- Engine failures, exact-name: 0 of 34 jobs.
- Engine failures, consensus (m 1): 0 of 184 jobs.
- Engine failures, consensus (m 2): 0 of 97 jobs.
- Engine failures, consensus (m 3): 0 of 97 jobs.
- Engine failures, download cap 3: 0 of 97 jobs.
- Engine failures, download cap 5: 0 of 168 jobs.
- Engine failures, download cap 10: 0 of 218 jobs.
- Engine failures, sensitivity run: 0 of 193 jobs.
- Engine failures, fits-text: 0 of 95 jobs.

## Videos

| Video | Audit | Truth | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E16 | passed | embedded-text | 6 | 3947 | 0.598 | 0.298 | 274 | 955 | 0.092 | 1.000 | 0 | 0 (—) | 0 |
| E17 | passed | pgs-timeline | 7 | 4354 | 0.196 | 0.082 | 772 | 2128 | 0.383 | 1.000 | 6 | 6 (1.000) | 0 |
| V01 | suspect | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V04 | passed | embedded-text | 34 | 17715 | 0.179 | 0.076 | 1177 | 3978 | 0.567 | 1.000 | 5 | 5 (1.000) | 0 |
| V06 | suspect | embedded-text | 24 | 38522 | 0.870 | 0.685 | 74 | 462 | 0.055 | 0.458 | 13 | 0 (0.000) | 0 |
| V08 | passed | embedded-text | 4 | 608 | 0.508 | 0.423 | 336 | 2578 | 0.327 | 0.750 | 1 | 0 (0.000) | 0 |
| V13 | suspect | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V15 | suspect | pgs-timeline | 56 | 41557 | 0.720 | 0.491 | 157 | 1312 | 0.121 | 0.875 | 0 | 0 (—) | 0 |
| V19 | suspect | embedded-text | 71 | 11702 | 0.615 | 0.482 | 170 | 2913 | 0.259 | 0.972 | 18 | 18 (1.000) | 0 |
| V21 | suspect | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V25 | passed | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V41 | passed | embedded-text | 16 | 12018 | 0.177 | 0.072 | 1096 | 4266 | 0.527 | 1.000 | 14 | 14 (1.000) | 0 |

## Corpus limits

- Piecewise (`steps`) results rest on two candidates and on synthetic tests.
- Videos whose truth audit is `suspect`, or whose truth is a PGS timeline, are named with their status in the video table.
- From the trial, not from a scored run: 12 cases; 8 have a fitting English file. V19's English files belong to another cut. V15's and V21's truths are suspect, and V15's is a PGS timeline. The one hash match sits on V25's twin.
- The trial downloaded 118 English files; helper dataset v1 holds 117, because only the files the trial marked valid are kept.
