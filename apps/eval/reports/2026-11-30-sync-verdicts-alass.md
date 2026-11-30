# Sync verdicts: alass (2026-11-30)

## Run

- Sync metrics: v1. Sync metrics SHA-256: 9daf2a8c7f3f9122fe043eca9bdc42138f28596340d9b528fb635c7000123a9f
- Corpus index SHA-256: 34193d0d9598dcc8fedd675d16baffac2b283770056377db234e1fc745128fbe
- Case SHA-256: E16 30e31d7193c92f1d2d0986339a39f8e91c370b5ede89ecaadde4e503fce3030e, E17 f012d944d1de398351c16c86db41322b8107ae4745b6db9a4934274a75c448a1, V01 bb1e1c2a1ae49ee7316bb75b4ee609d0bbb00b45ef57b3f97a0d8b5602a6b80c, V04 48895f4758824f36f0ff77e3e7b988ee803d434376649500b68cfb9ab6d89b21, V06 480d50a715a78b93d4116231005f102423282808ac2eeba83ec7b372628dacd2, V08 47ebcdd4b83ca01b9dbc9ec15a7a3c0dc01866ef2757368d043c326613f9cc6c, V13 f37fe85732fb169746dd32eca21f5d6d6d879b91131b8f3d1257fc295b153f82, V15 4a6c0bc467f16f5d695e6ee8c8457aa8c3ee5cb42aff3e4f7a36e184c77cac53, V19 a6bcedce17c770829220709973798728999df5d3f5b04374ae9cfc5878543dac, V41 793e74c9de9cb60b546d239a30482de90a42acae8f6fe053a6cc47ccb8a8bf6c, V21 449df0826d7011a9f1647b0d4eff25319d8d09944774674d403b725a0d4d1ea3, V25 e32c45efc136aed953c722c7eafd7f61a8cda4850ea8240a1b45d3d8cb9ce421
- Code: eval source tree 67b79f20b5f2c62258d73c5db43c33bbaf4e4501, subtitle-core source tree 60609a04b5449f05ffbb36f0b1fd34f5f8bb1012, sync engine source tree 4e043157114ea02a0e66f35c8e8bec610f7b425c
- Uncommitted source changes: no
- Engine: alass.
- Runs: 1.

## Tier 1 jobs (SubLock thresholds)

| Mode | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| truth | 255 | 181012 | 0.721 | 0.498 | 152 | 989 | 0.098 | 0.800 | 51 | 5 (0.098) | 0 |
| fits-text | 95 | 92983 | 0.775 | 0.551 | 130 | 781 | 0.083 | 0.663 | 30 | 0 (0.000) | 0 |

## Fit thresholds (sync metrics §5)

| Threshold set | Accepted | Changed fields | Synced | Synced share | Confident-wrong | Confident-wrong share |
| --- | --- | --- | --- | --- | --- | --- |
| coverage 0.8, cost 2, p90 350 ms |  | 3 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.8, cost 2, p90 500 ms |  | 2 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.8, cost 2, p90 750 ms |  | 3 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.8, cost 2.35, p90 350 ms |  | 2 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.8, cost 2.35, p90 500 ms |  | 1 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.8, cost 2.35, p90 750 ms |  | 2 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.8, cost 2.7, p90 350 ms |  | 3 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.8, cost 2.7, p90 500 ms |  | 2 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.8, cost 2.7, p90 750 ms |  | 3 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.84, cost 2, p90 350 ms |  | 2 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.84, cost 2, p90 500 ms |  | 1 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.84, cost 2, p90 750 ms |  | 2 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.84, cost 2.35, p90 350 ms |  | 1 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.84, cost 2.35, p90 500 ms |  | 0 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.84, cost 2.35, p90 750 ms |  | 1 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.84, cost 2.7, p90 350 ms |  | 2 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.84, cost 2.7, p90 500 ms |  | 1 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.84, cost 2.7, p90 750 ms |  | 2 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.88, cost 2, p90 350 ms |  | 3 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.88, cost 2, p90 500 ms |  | 2 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.88, cost 2, p90 750 ms |  | 3 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.88, cost 2.35, p90 350 ms |  | 2 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.88, cost 2.35, p90 500 ms |  | 1 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.88, cost 2.35, p90 750 ms |  | 2 | 97 | 0.277 | 21 | 0.216 |
| coverage 0.88, cost 2.7, p90 350 ms |  | 3 | 62 | 0.177 | 4 | 0.065 |
| coverage 0.88, cost 2.7, p90 500 ms |  | 2 | 81 | 0.231 | 5 | 0.062 |
| coverage 0.88, cost 2.7, p90 750 ms |  | 3 | 97 | 0.277 | 21 | 0.216 |

Accepted threshold set: none, no set keeps confident-wrong at or below 2 %.

## Reference tiers (sync metrics §6)

| Tier | Jobs | Synced | Confident-wrong | Confident-wrong share | Added over tier 1 | Ships |
| --- | --- | --- | --- | --- | --- | --- |
| tier-2 | 162 | 56 | 41 | 0.732 | 3 | no |
| tier-3 (min 2) | 243 | 122 | 115 | 0.943 | 3 | no |
| tier-3 (min 3) | 230 | 111 | 104 | 0.937 | 3 | no |
| tier-3 (min 4) | 155 | 78 | 73 | 0.936 | 3 | no |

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
| E16 | passed | embedded-text | 6 | 3947 | 0.566 | 0.266 | 291 | 949 | 0.093 | 1.000 | 0 | 0 (—) | 0 |
| E17 | passed | pgs-timeline | 9 | 5630 | 0.455 | 0.242 | 407 | 1206 | 0.161 | 1.000 | 0 | 0 (—) | 0 |
| V01 | suspect | embedded-text | 8 | 2689 | 0.467 | 0.223 | 388 | 1506 | 0.212 | 1.000 | 0 | 0 (—) | 0 |
| V04 | passed | embedded-text | 43 | 45400 | 0.590 | 0.273 | 279 | 958 | 0.090 | 0.674 | 14 | 0 (0.000) | 0 |
| V06 | suspect | embedded-text | 50 | 81415 | 0.871 | 0.654 | 107 | 453 | 0.053 | 0.460 | 28 | 1 (0.036) | 0 |
| V08 | passed | embedded-text | 12 | 2206 | 0.720 | 0.673 | 0 | 1751 | 0.184 | 0.500 | 4 | 0 (0.000) | 0 |
| V13 | suspect | embedded-text | 4 | 2312 | 0.922 | 0.920 | 3 | 20 | 0.054 | 0.500 | 4 | 2 (0.500) | 0 |
| V15 | suspect | pgs-timeline | 122 | 98845 | 0.714 | 0.513 | 137 | 1086 | 0.107 | 0.795 | 22 | 0 (0.000) | 0 |
| V19 | suspect | embedded-text | 72 | 13391 | 0.733 | 0.567 | 119 | 1933 | 0.173 | 0.972 | 2 | 2 (1.000) | 0 |
| V21 | suspect | embedded-text | 1 | 577 | 0.594 | 0.307 | 258 | 4018 | 0.170 | 1.000 | 0 | 0 (—) | 0 |
| V25 | passed | embedded-text | 6 | 3522 | 0.981 | 0.981 | 0 | 43 | 0.012 | 0.000 | 6 | 0 (0.000) | 0 |
| V41 | passed | embedded-text | 17 | 14061 | 0.766 | 0.512 | 145 | 1185 | 0.120 | 0.941 | 1 | 0 (0.000) | 0 |

## Corpus limits

- Piecewise (`steps`) results rest on two candidates and on synthetic tests.
- Videos whose truth audit is `suspect`, or whose truth is a PGS timeline, are named with their status in the video table.
