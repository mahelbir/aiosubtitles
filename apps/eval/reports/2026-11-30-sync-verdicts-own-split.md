# Sync verdicts: own-split (2026-11-30)

## Run

- Sync metrics: v1. Sync metrics SHA-256: 9daf2a8c7f3f9122fe043eca9bdc42138f28596340d9b528fb635c7000123a9f
- Corpus index SHA-256: 34193d0d9598dcc8fedd675d16baffac2b283770056377db234e1fc745128fbe
- Case SHA-256: E16 30e31d7193c92f1d2d0986339a39f8e91c370b5ede89ecaadde4e503fce3030e, E17 f012d944d1de398351c16c86db41322b8107ae4745b6db9a4934274a75c448a1, V01 bb1e1c2a1ae49ee7316bb75b4ee609d0bbb00b45ef57b3f97a0d8b5602a6b80c, V04 48895f4758824f36f0ff77e3e7b988ee803d434376649500b68cfb9ab6d89b21, V06 480d50a715a78b93d4116231005f102423282808ac2eeba83ec7b372628dacd2, V08 47ebcdd4b83ca01b9dbc9ec15a7a3c0dc01866ef2757368d043c326613f9cc6c, V13 f37fe85732fb169746dd32eca21f5d6d6d879b91131b8f3d1257fc295b153f82, V15 4a6c0bc467f16f5d695e6ee8c8457aa8c3ee5cb42aff3e4f7a36e184c77cac53, V19 a6bcedce17c770829220709973798728999df5d3f5b04374ae9cfc5878543dac, V41 793e74c9de9cb60b546d239a30482de90a42acae8f6fe053a6cc47ccb8a8bf6c, V21 449df0826d7011a9f1647b0d4eff25319d8d09944774674d403b725a0d4d1ea3, V25 e32c45efc136aed953c722c7eafd7f61a8cda4850ea8240a1b45d3d8cb9ce421
- Code: eval source tree 67b79f20b5f2c62258d73c5db43c33bbaf4e4501, subtitle-core source tree 60609a04b5449f05ffbb36f0b1fd34f5f8bb1012, sync engine source tree 4e043157114ea02a0e66f35c8e8bec610f7b425c
- Uncommitted source changes: no
- Engine: own-split.
- Runs: 1.

## Tier 1 jobs (SubLock thresholds)

| Mode | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| truth | 255 | 180591 | 0.735 | 0.507 | 144 | 989 | 0.098 | 0.796 | 51 | 3 (0.059) | 0 |
| fits-text | 95 | 92927 | 0.784 | 0.562 | 125 | 764 | 0.083 | 0.674 | 30 | 0 (0.000) | 0 |

## Fit thresholds (sync metrics §5)

| Threshold set | Accepted | Changed fields | Synced | Synced share | Confident-wrong | Confident-wrong share |
| --- | --- | --- | --- | --- | --- | --- |
| coverage 0.8, cost 2, p90 350 ms |  | 3 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.8, cost 2, p90 500 ms |  | 2 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.8, cost 2, p90 750 ms |  | 3 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.8, cost 2.35, p90 350 ms |  | 2 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.8, cost 2.35, p90 500 ms |  | 1 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.8, cost 2.35, p90 750 ms |  | 2 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.8, cost 2.7, p90 350 ms |  | 3 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.8, cost 2.7, p90 500 ms |  | 2 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.8, cost 2.7, p90 750 ms |  | 3 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.84, cost 2, p90 350 ms |  | 2 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.84, cost 2, p90 500 ms |  | 1 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.84, cost 2, p90 750 ms |  | 2 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.84, cost 2.35, p90 350 ms |  | 1 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.84, cost 2.35, p90 500 ms |  | 0 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.84, cost 2.35, p90 750 ms |  | 1 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.84, cost 2.7, p90 350 ms |  | 2 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.84, cost 2.7, p90 500 ms |  | 1 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.84, cost 2.7, p90 750 ms |  | 2 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.88, cost 2, p90 350 ms |  | 3 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.88, cost 2, p90 500 ms |  | 2 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.88, cost 2, p90 750 ms |  | 3 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.88, cost 2.35, p90 350 ms |  | 2 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.88, cost 2.35, p90 500 ms |  | 1 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.88, cost 2.35, p90 750 ms |  | 2 | 101 | 0.289 | 23 | 0.228 |
| coverage 0.88, cost 2.7, p90 350 ms |  | 3 | 63 | 0.180 | 3 | 0.048 |
| coverage 0.88, cost 2.7, p90 500 ms |  | 2 | 81 | 0.231 | 3 | 0.037 |
| coverage 0.88, cost 2.7, p90 750 ms |  | 3 | 101 | 0.289 | 23 | 0.228 |

Accepted threshold set: none, no set keeps confident-wrong at or below 2 %.

## Reference tiers (sync metrics §6)

| Tier | Jobs | Synced | Confident-wrong | Confident-wrong share | Added over tier 1 | Ships |
| --- | --- | --- | --- | --- | --- | --- |
| tier-2 | 162 | 56 | 42 | 0.750 | 2 | no |
| tier-3 (min 2) | 243 | 129 | 123 | 0.953 | 2 | no |
| tier-3 (min 3) | 230 | 118 | 112 | 0.949 | 2 | no |
| tier-3 (min 4) | 155 | 85 | 81 | 0.953 | 2 | no |

Tier 2: does not ship.
Tier 3: does not ship.

## Engine failures

- Engine failures, threshold run: 0 of 350 jobs.
- Engine failures, tier-2: 0 of 162 jobs.
- Engine failures, tier-3 (min 2): 0 of 243 jobs.
- Engine failures, tier-3 (min 3): 0 of 230 jobs.
- Engine failures, tier-3 (min 4): 0 of 155 jobs.

## Videos

| Video | Audit | Truth | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E16 | passed | embedded-text | 6 | 3947 | 0.594 | 0.296 | 276 | 935 | 0.093 | 1.000 | 0 | 0 (—) | 0 |
| E17 | passed | pgs-timeline | 9 | 5630 | 0.487 | 0.263 | 370 | 1186 | 0.169 | 1.000 | 0 | 0 (—) | 0 |
| V01 | suspect | embedded-text | 8 | 2711 | 0.507 | 0.265 | 342 | 1519 | 0.205 | 1.000 | 0 | 0 (—) | 0 |
| V04 | passed | embedded-text | 43 | 46083 | 0.611 | 0.271 | 278 | 999 | 0.097 | 0.674 | 14 | 0 (0.000) | 0 |
| V06 | suspect | embedded-text | 50 | 81331 | 0.864 | 0.638 | 109 | 460 | 0.054 | 0.440 | 28 | 0 (0.000) | 0 |
| V08 | passed | embedded-text | 12 | 2252 | 0.692 | 0.648 | 0 | 1968 | 0.206 | 0.667 | 4 | 0 (0.000) | 0 |
| V13 | suspect | embedded-text | 4 | 2312 | 0.920 | 0.919 | 0 | 12 | 0.055 | 0.750 | 4 | 3 (0.750) | 0 |
| V15 | suspect | pgs-timeline | 122 | 98765 | 0.742 | 0.548 | 113 | 1077 | 0.105 | 0.795 | 22 | 0 (0.000) | 0 |
| V19 | suspect | embedded-text | 72 | 12307 | 0.748 | 0.594 | 105 | 1784 | 0.152 | 0.944 | 2 | 0 (0.000) | 0 |
| V21 | suspect | embedded-text | 1 | 597 | 0.618 | 0.345 | 250 | 3900 | 0.179 | 1.000 | 0 | 0 (—) | 0 |
| V25 | passed | embedded-text | 6 | 3522 | 0.981 | 0.981 | 0 | 43 | 0.012 | 0.000 | 6 | 0 (0.000) | 0 |
| V41 | passed | embedded-text | 17 | 14061 | 0.764 | 0.521 | 141 | 1201 | 0.119 | 0.941 | 1 | 0 (0.000) | 0 |

## Corpus limits

- Piecewise (`steps`) results rest on two candidates and on synthetic tests.
- Videos whose truth audit is `suspect`, or whose truth is a PGS timeline, are named with their status in the video table.
