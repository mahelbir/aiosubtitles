# Sync bake-off: lapse (2026-11-30)

## Run

- Sync metrics: v1. Sync metrics SHA-256: 9daf2a8c7f3f9122fe043eca9bdc42138f28596340d9b528fb635c7000123a9f
- Corpus index SHA-256: 34193d0d9598dcc8fedd675d16baffac2b283770056377db234e1fc745128fbe
- Case SHA-256: E16 30e31d7193c92f1d2d0986339a39f8e91c370b5ede89ecaadde4e503fce3030e, E17 f012d944d1de398351c16c86db41322b8107ae4745b6db9a4934274a75c448a1, V01 bb1e1c2a1ae49ee7316bb75b4ee609d0bbb00b45ef57b3f97a0d8b5602a6b80c, V04 48895f4758824f36f0ff77e3e7b988ee803d434376649500b68cfb9ab6d89b21, V06 480d50a715a78b93d4116231005f102423282808ac2eeba83ec7b372628dacd2, V08 47ebcdd4b83ca01b9dbc9ec15a7a3c0dc01866ef2757368d043c326613f9cc6c, V13 f37fe85732fb169746dd32eca21f5d6d6d879b91131b8f3d1257fc295b153f82, V15 4a6c0bc467f16f5d695e6ee8c8457aa8c3ee5cb42aff3e4f7a36e184c77cac53, V19 a6bcedce17c770829220709973798728999df5d3f5b04374ae9cfc5878543dac, V41 793e74c9de9cb60b546d239a30482de90a42acae8f6fe053a6cc47ccb8a8bf6c, V21 449df0826d7011a9f1647b0d4eff25319d8d09944774674d403b725a0d4d1ea3, V25 e32c45efc136aed953c722c7eafd7f61a8cda4850ea8240a1b45d3d8cb9ce421
- Code: eval source tree 67b79f20b5f2c62258d73c5db43c33bbaf4e4501, subtitle-core source tree 60609a04b5449f05ffbb36f0b1fd34f5f8bb1012, sync engine source tree 4e043157114ea02a0e66f35c8e8bec610f7b425c
- Uncommitted source changes: no
- Engine: lapse.
- Runs: 3.

## Primary

Primary score (pooled ±350 ms, constant + drift + steps, both modes, mean of runs): 0.881
Run values: 0.881, 0.881, 0.881; run spread 0.000.
Passed-audit sensitivity (no decision): 0.741.

## Secondary (mean of runs)

- ±150 ms: 0.706; median 84 ms; p90 398 ms; over 1 s 0.029.
- Wrong rate: 0.020; confident-wrong 0 of 47 synced (0.000).
- Degraded fits: 1 of 30 fits jobs.
- Time per job: median 2865 ms, p90 6931 ms (wall clock, all runs).
- Engine failures per run: 0, 0, 0.

## Breakdown by reference mode (run 1)

| Mode | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| truth | 35 | 52057 | 0.852 | 0.637 | 76 | 439 | 0.030 | 0.000 | 32 | 0 (0.000) | 0 |
| fits-text | 16 | 27345 | 0.935 | 0.838 | 98 | 236 | 0.027 | 0.063 | 15 | 0 (0.000) | 0 |

## Breakdown by class (run 1)

| Class | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| constant | 33 | 51884 | 0.934 | 0.844 | 70 | 240 | 0.025 | 0.030 | 29 | 0 (0.000) | 0 |
| drift | 16 | 25758 | 0.771 | 0.424 | 165 | 519 | 0.035 | 0.000 | 16 | 0 (0.000) | 0 |
| steps | 2 | 1760 | 0.930 | 0.758 | 70 | 241 | 0.037 | 0.000 | 2 | 0 (0.000) | 0 |
| fits | 32 | 31670 | 0.954 | 0.849 | 43 | 252 | 0.021 | 0.063 | 26 | 0 (0.000) | 0 |

## Videos

| Video | Audit | Truth | Jobs | Lines | ±350 ms | ±150 ms | Median ms | p90 ms | Over 1 s | Wrong rate | Synced | Confident-wrong | Engine failures |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E16 | passed | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| E17 | passed | pgs-timeline | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V01 | suspect | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V04 | passed | embedded-text | 14 | 21911 | 0.731 | 0.342 | 201 | 520 | 0.033 | 0.000 | 14 | 0 (0.000) | 0 |
| V06 | suspect | embedded-text | 24 | 46648 | 0.920 | 0.747 | 86 | 298 | 0.029 | 0.000 | 24 | 0 (0.000) | 0 |
| V08 | passed | embedded-text | 8 | 1430 | 0.980 | 0.976 | 0 | 0 | 0.017 | 0.250 | 4 | 0 (0.000) | 0 |
| V13 | suspect | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V15 | suspect | pgs-timeline | 26 | 34759 | 0.970 | 0.960 | 48 | 112 | 0.021 | 0.038 | 22 | 0 (0.000) | 0 |
| V19 | suspect | embedded-text | 4 | 1902 | 0.932 | 0.773 | 60 | 240 | 0.037 | 0.000 | 2 | 0 (0.000) | 0 |
| V21 | suspect | embedded-text | 0 | 0 | — | — | — | — | — | — | 0 | 0 (—) | 0 |
| V25 | passed | embedded-text | 6 | 3522 | 0.981 | 0.981 | 0 | 43 | 0.012 | 0.000 | 6 | 0 (0.000) | 0 |
| V41 | passed | embedded-text | 1 | 900 | 0.971 | 0.969 | 0 | 1 | 0.024 | 0.000 | 1 | 0 (0.000) | 0 |

## Engine comparison (sync metrics §4.1)

| Engine | Primary (mean of runs) | Run spread | Over 1 s | Confident-wrong | Median job ms |
| --- | --- | --- | --- | --- | --- |
| own-split | 0.885 | 0.000 | 0.029 | 0 | 444 |
| lapse | 0.881 | 0.000 | 0.029 | 0 | 2865 |
| alass | 0.874 | 0.000 | 0.028 | 2 | 2418 |

Winner: alass.

## Corpus limits

- Piecewise (`steps`) results rest on two candidates and on synthetic tests.
- Videos whose truth audit is `suspect`, or whose truth is a PGS timeline, are named with their status in the video table.
