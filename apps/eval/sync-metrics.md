# AIOSubtitles sync evaluation metrics, version 1 (frozen v1)

Status: frozen v1. This file freezes as `apps/eval/sync-metrics.md`. Its SHA-256 goes to `apps/eval/sync-metrics.lock`
before the first scored sync run. Once frozen, it does not change. A change opens `sync-metrics-v2.md`, and old sync
reports stay bound to v1. The CLI refuses every command while this file and its lock disagree.

Sources: the sync spec (`docs/superpowers/specs/2026-11-29-subtitle-sync-design.md`, sections Eval, Reference, Fit
check and Corpus limits) and `.agents/subtitle-sync.md`. If a source and this file disagree on a definition, this file
wins. The ranking metrics stay in `apps/eval/metrics.md`; nothing here changes them.

## 0. Rules that apply to every sync metric

| Rule               | Statement                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read-only corpus   | The harness reads Atlas by absolute path (`--atlas <path>`) and writes nothing there.                                                                  |
| Frozen first       | The criteria and every threshold below are written before the first scored run. No value is changed after looking at a result.                         |
| Privacy            | Committed reports hold aggregates and video codes only. No release names, file names, row ids, candidate ids, URLs, hashes of private files or tokens. |
| Determinism        | The same corpus, code and engine give the same scores. Time per job (§3.9) is the one wall-clock value; it is reported, never compared byte for byte.  |
| Corpus fingerprint | Every report records the SHA-256 of `eval/corpus/index.json`, of each `case.json` it read, and of this file.                                           |
| Rounding           | Values are rounded once, with the ranking eval's `normalizeScore`, before any comparison or tie check.                                                 |

## 1. Units

### 1.1 Videos and candidates

- Videos: every case in `eval/corpus/index.json`. Twins are not cases.
- A job candidate is a `case.json` candidate with a non-null `expectedClass` whose `local.json` row is valid
  (`isValid === true`) and has a raw blob. Classes sit only on valid first-of-key candidates, so a job candidate is one
  content group.
- Candidate cues: the raw blob parsed with the product parser (`buildFileFacts` of `@repo/subtitle-core`), cues with
  their text.
- Truth cues: `case.json` → `truth.cues`, `[startMs, endMs]` pairs with no text.

### 1.2 Reference modes

| Mode        | Reference cues                           | Has text | Where                                                       |
| ----------- | ---------------------------------------- | -------- | ----------------------------------------------------------- |
| `truth`     | the truth timeline                       | no       | every job candidate                                         |
| `fits-text` | the chosen `fits` candidate of the video | yes      | videos with a `fits` candidate other than the job candidate |

- The chosen `fits` candidate is the `fits` candidate with the most dialogue cues (§2.1), then the lowest candidate
  id. When it is the job candidate itself, the next one in that order is taken; with none left the job has no
  `fits-text` reference and does not run in that mode.
- `fits-text` stands in for tier 1: a verified hash match is a fitting subtitle with text, and no corpus row carries a
  hash match.

### 1.3 A job

A job is one (job candidate, reference) pair: the engine gets the candidate cues, the reference cues, whether the
reference has text and an abort signal, and returns a timing map. The map is applied to the candidate cues with
`applyTimingMap`. An engine error, or no answer within 60 000 ms, leaves the cues unchanged and gives the verdict
`unsynced`, the way the sync job settles a slot. Each job list (a bake-off run, the threshold run of §5, the tier-2
jobs, the tier-3 jobs at each minimum) counts its engine failures and keeps the first failure's message, absolute paths
replaced by `<path>`; the report prints both. A bake-off run or a threshold run in which every job failed writes no
report and stops with that message, so a broken engine is never scored as unchanged cues. A tier whose every job
failed is reported as not scored, with its first message, and does not ship (§6).

The verdict of a job is `checkSyncFit` on the re-timed cues against the job's reference, with the threshold set under
test. The bake-off uses `SUBTITLE_SYNC_FIT_THRESHOLDS` (SubLock's set).

## 2. Per-line error

### 2.1 Dialogue filter

`selectDialogueCues` of `@repo/subtitle-core`: candidate cues with `hasText: true`, truth cues with `hasText: false`
(duration filter only).

### 2.2 Line matcher

SubLock's line matcher: `alignCueGroups` between the dialogue cues of the re-timed candidate and the dialogue truth
cues, band 28 lines. For each aligned group pair:

- one-to-one shape (as many candidate lines as truth lines): each candidate line's error is its start minus the start
  of the truth line at the same index;
- any other shape: every candidate line of the group gets the group's error, the first candidate start minus the
  first truth start.

A matched line carries its error in ms and its truth start. The absolute value is the line's error below. A skipped
line is not matched and carries no error.

## 3. Metrics

Pooled values take every matched line of every job in the set at once; a job with more lines weighs more.

| #   | Metric                   | Definition                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 | Within ±350 ms (primary) | matched lines with error ≤ 350 ms / matched lines, pooled                                                                                                                                                                                                                                                                                               |
| 3.2 | Within ±150 ms           | the same with 150 ms                                                                                                                                                                                                                                                                                                                                    |
| 3.3 | Median error             | the median of the matched lines' errors, pooled                                                                                                                                                                                                                                                                                                         |
| 3.4 | p90 error                | the 0.9 linear quantile of the same errors                                                                                                                                                                                                                                                                                                              |
| 3.5 | Over 1 s                 | matched lines with error > 1000 ms / matched lines, pooled                                                                                                                                                                                                                                                                                              |
| 3.6 | Wrong rate               | wrong jobs (§3.10) / jobs                                                                                                                                                                                                                                                                                                                               |
| 3.7 | Confident-wrong          | jobs with a `synced` verdict that are scored wrong; reported as a count and as a share of the `synced` verdicts                                                                                                                                                                                                                                         |
| 3.8 | Degraded fits            | `fits` job candidates whose ±350 ms share (per job, §3.1) after re-timing is more than 2 points (0.02) below the share of the same cues before re-timing; reported as a count and as a share of the `fits` jobs whose two shares are both defined. A fit with no matched line before or after re-timing has a 0/0 share (§3.11) and is left out of both |
| 3.9 | Time per job             | wall-clock ms of the engine call alone; median and p90 over the jobs of all runs                                                                                                                                                                                                                                                                        |

### 3.10 Wrong

A job is wrong when it has no matched line, or when more than 5 % of its matched lines have an error over 1000 ms, or
when one of its windows is wrong. A window starts at the truth start of a matched line and holds every matched line
whose truth start lies from that start up to, but not including, 5 minutes (300 000 ms) later. A window is wrong when it
holds at least 10 lines and the median error of all its lines is over 500 ms. There is one window per matched line;
no smaller part of a window is checked on its own.

### 3.11 Ratios that are 0/0

A share whose denominator is zero is undefined: null, shown as `—`, left out of every comparison, and the report says
on how many jobs it is defined.

## 4. Engine bake-off (`sync-bakeoff`)

- Jobs: every job candidate of class `constant`, `drift` or `steps`, in both reference modes; and every `fits` job
  candidate, in both reference modes, for §3.8 only. `wrong` and `recap` candidates do not enter the bake-off.
- Runs: 3 runs per engine. Every run calls the engine again for every job.
- Primary score of an engine: the mean over the 3 runs of the pooled ±350 ms share (§3.1) over the `constant`,
  `drift` and `steps` jobs of both modes. Run spread: the largest minus the smallest of the 3 run values.
- Secondary, reported and used only by the tie rule: §3.2–3.9, from the same jobs, each the mean of the 3 runs (time
  per job over all runs).
- Breakdowns, descriptive: per reference mode, per class, and per video with its audit status and truth kind.
- Passed-audit sensitivity line: the primary score over videos whose `truthAudit.status` is `passed`. No decision is
  made on it.

### 4.1 Winner

- The winner is the engine with the highest primary score.
- Two engines tie when their primary gap is below max(2 points (0.02), the larger of their two run spreads).
- A tie is broken, in order, by the lower over-1 s share (§3.5), then the lower confident-wrong count (§3.7), then the
  lower median time per job (§3.9). An engine that ties the leader and wins the tie break leads.
- The comparison runs over the engines whose bake-off summaries exist for the same report date and carry the same
  corpus fingerprint and code fingerprint as the current run. Every other summary of that date is skipped and listed
  in the report.

## 5. Fit thresholds (`sync-verdicts`)

- Jobs: every job candidate of any class, in both reference modes (§1.2), one run, with the engine named by
  `--engine`.
- Threshold sets: SubLock's set (`SUBTITLE_SYNC_FIT_THRESHOLDS`) and the grid below. Each grid set changes only the
  three listed fields of SubLock's set; every other field keeps SubLock's value. The grid holds 27 sets, SubLock's set
  among them.

| Field           | Grid values      | SubLock value |
| --------------- | ---------------- | ------------- |
| `coverage`      | 0.80, 0.84, 0.88 | 0.84          |
| `meanGroupCost` | 2.0, 2.35, 2.7   | 2.35          |
| `residualP90Ms` | 350, 500, 750    | 500           |

- Per set: the synced share (`synced` verdicts / jobs) and confident-wrong (§3.7, count and share of `synced`
  verdicts).
- Accepted set: the strictest SubLock-derived set that keeps confident-wrong at most 2 % (0.02) of its `synced`
  verdicts while keeping the most `synced` results. Among the sets within that share, the most `synced` verdicts win;
  equal counts go to the lower confident-wrong count, then to the stricter set: the higher `coverage`, then the lower
  `meanGroupCost`, then the lower `residualP90Ms`. A set with no `synced` verdict has an undefined share and is never
  accepted. With no eligible set, no set is accepted and the report says so.

## 6. Reference tiers 2 and 3 (`sync-verdicts`)

- Tier 1 in this corpus: the `fits-text` reference of §1.2.
- Tier 2: the reference is a valid first-of-key candidate of the video, of any class, with a release name whose
  parsed source family equals the video file name's and whose parsed release group is set and differs from the
  video's (case ignored). Among several, the most dialogue cues wins, then the lowest candidate id. Videos whose file
  name has no source family or no group have no tier-2 reference.
- Tier 3: the time families are the `local.json` `timeFamily` labels of the video's valid first-of-key candidates; a
  family's size is its number of such candidates. The largest family wins, then the one whose best member has the most
  dialogue cues, then the lowest candidate id of that member. It is a reference only when its size reaches the
  minimum; the minimum is measured at 2, 3 and 4. The reference is the family member with the most dialogue cues, then
  the lowest candidate id.
- Jobs per tier: every job candidate of the video that is not the reference itself, one run, with text, judged with
  the accepted threshold set of §5 (SubLock's set when none is accepted).
- An added result: a job candidate whose tier job is `synced` and not wrong, while its tier-1 job is missing, not
  `synced`, or wrong.
- A tier ships when its confident-wrong share is at most 2 % (0.02) of its `synced` verdicts and it adds at least one
  result over tier 1 alone. Tier 3 ships at the smallest measured minimum that passes; with none, it does not ship.
- A tier whose every job failed in the engine is not scored: the report prints `not scored` with its first failure
  message, and the tier does not ship. The threshold and tier-1 results still stand.

## 7. Corpus limits (printed in every sync report)

- Piecewise (`steps`) results rest on two candidates and on synthetic tests.
- Videos whose truth audit is `suspect`, and videos whose truth is a PGS timeline (`truth.kind` `pgs-timeline`), are
  named with their status in the per-video table.

## 8. Report format

- Files: `apps/eval/reports/<YYYY-MM-DD>-sync-bakeoff-<engine>.md` and
  `apps/eval/reports/<YYYY-MM-DD>-sync-verdicts-<engine>.md`, committed.
- Header: this file's SHA-256, the corpus fingerprint, the engine, the run count.
- Body, aggregates and video codes only: the metric tables of §4–6, the decisions their rules give, the per-video table
  and the corpus limits of §7.
- The bake-off summary of each engine, aggregates only, goes to `apps/eval/.out/sync/` (git-ignored), where the
  winner comparison of §4.1 reads it.
- Never in any output: release names, file names, row ids, candidate ids, URLs, `auth=` tokens, raw hashes.
