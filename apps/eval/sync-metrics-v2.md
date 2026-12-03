# AIOSubtitles sync evaluation metrics, version 2 (frozen v2)

Status: frozen v2. This file freezes as `apps/eval/sync-metrics-v2.md`. Its SHA-256 goes to
`apps/eval/sync-metrics-v2.lock` before the first scored helper-tier run. Once frozen, it does not change. A change
opens `sync-metrics-v3.md`, and old helper-tier reports stay bound to v2. v1 (`apps/eval/sync-metrics.md`), its lock and
its reports stay as they are. The CLI refuses every command while this file and its lock disagree.

Written after the 2026-12-03 trial numbers were seen: the trial results in the Evidence section of the spec below were
known when these rules were written. They are not scored eval results and bind nothing here.

Sources: the sync helper language spec (`docs/superpowers/specs/2026-12-03-sync-helper-language-design.md`, sections
Phase 1 — Eval and Corpus limits) and `.agents/subtitle-sync.md`. If a source and this file disagree on a definition,
this file wins. The ranking metrics stay in `apps/eval/metrics.md`; nothing here changes them.

## 0. Rules that apply to every sync metric

| Rule               | Statement                                                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Read-only corpus   | The harness reads Atlas (`--atlas <path>`) and the helper dataset (`--helper-dataset <path>`) by absolute path and writes nothing to either.                 |
| Frozen first       | The criteria and every threshold below are written before the first scored run. No value is changed after looking at a result.                               |
| Privacy            | Committed reports hold aggregates and video codes only. No release names, file names, row ids, candidate ids, URLs, hashes of private files or tokens.       |
| Determinism        | The same corpus, code and engine give the same scores. Time per job (§3.9) is the one wall-clock value; it is reported, never compared byte for byte.        |
| Corpus fingerprint | Every report records the SHA-256 of `eval/corpus/index.json`, of each `case.json` it read, of the helper dataset's `manifest.json` (§1.4), and of this file. |
| Rounding           | Values are rounded once, with the ranking eval's `normalizeScore`, before any comparison or tie check.                                                       |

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

| Mode        | Reference cues                              | Has text | Where                                                       |
| ----------- | ------------------------------------------- | -------- | ----------------------------------------------------------- |
| `truth`     | the truth timeline                          | no       | every job candidate                                         |
| `fits-text` | the chosen `fits` candidate of the video    | yes      | videos with a `fits` candidate other than the job candidate |
| `helper`    | the reference a helper tier rule picks (§6) | yes      | videos where a helper tier picks a reference                |

- The chosen `fits` candidate is the `fits` candidate with the most dialogue cues (§2.1), then the lowest candidate
  id. When it is the job candidate itself, the next one in that order is taken; with none left the job has no
  `fits-text` reference and does not run in that mode.
- `fits-text` stands in for tier 1: a verified hash match is a fitting subtitle with text, and no corpus row carries a
  hash match. In v2 it appears only as a descriptive line (§6.8).
- `helper`: a job candidate against a helper-language reference that a tier rule picks, with text. The exact
  release-name tier may pick a candidate of the video instead of a helper file (§6.3); its jobs are `helper` jobs too.

### 1.3 A job

A job is one (job candidate, reference) pair: the engine gets the candidate cues, the reference cues, whether the
reference has text and an abort signal, and returns a timing map. The map is applied to the candidate cues with
`applyTimingMap`. An engine error, or no answer within 60 000 ms, leaves the cues unchanged and gives the verdict
`unsynced`, the way the sync job settles a slot. Each job list (a bake-off run, the threshold run of §5, the exact
release-name tier jobs, the strict consensus tier jobs at each _m_, and each download-cap run of §7) counts its engine
failures and keeps the first failure's message, absolute paths replaced by `<path>`; the report prints both. A bake-off
run or a threshold run in which every job failed writes no report and stops with that message, so a broken engine is
never scored as unchanged cues. A tier whose every job failed is reported as not scored, with its first message, and
does not ship (§6).

The verdict of a job is `checkSyncFit` on the re-timed cues against the job's reference, with the threshold set under
test. The bake-off uses `SUBLOCK_SYNC_FIT_THRESHOLDS` (SubLock's set).

A helper tier's jobs are the video's job candidates of any class that lie outside its reference's time family
(`compareCueTimings` with the product setting, §6.1) and are not the reference. This mirrors the product's sync slots,
which leave out rows already in the reference's family. Each runs once, in mode `helper`.

### 1.4 Helper dataset

- An input of its own: a private, git-ignored dataset at `.agents/data/eval-private/helper-language/v1/`, which the
  CLI reads by absolute path through `--helper-dataset`, as it reads Atlas. Atlas stays read-only.
- Its manifest is `manifest.json` at the dataset root, with one entry per file: the case code and the source, the
  release names and the site-pack flag, the SHA-256 of the file, and its position in the selection order. The manifest
  holds nothing derived from the truth; the eval computes every class itself. The SHA-256 of `manifest.json` is
  recorded in the report header.
- The manifest also records its selection rule, exactly as the trial's `download-english.mjs` applies it. A dataset
  built by a different rule is a new version.
- Version 1 keeps only the trial's files that the trial marked valid: 117 English files over the 12 cases, at most 10
  per case, none from OpenSubtitles.
- A helper file that is missing, or whose bytes differ from its manifest SHA-256, stops the run before any score.
- Helper cues: the file parsed with the product parser (`buildFileFacts`), as for a candidate, with the helper language
  English (`eng`). A helper file's dialogue cues follow §2.1.
- The video's candidates are its valid first-of-key candidates with a raw blob; they are the user-language candidates
  of §6.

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

## 5. Cross-language fit thresholds (`sync-helper-tiers`)

- Jobs: the cross-language tier jobs of the chain (§6.2): the exact release-name tier jobs and the strict consensus
  tier jobs at _m_ = 1 whose reference language differs from the job candidate's. A (job candidate, reference) pair
  counts once, however many tiers give it. One run, with the engine named by `--engine`.
- Threshold sets: v1's 27-set grid below plus the shipped set (`SUBTITLE_SYNC_FIT_THRESHOLDS` of
  `@repo/subtitle-core/sync/check-sync-fit.js`, as it ships when this file freezes). Each grid set changes only the
  three listed fields of SubLock's set (`SUBLOCK_SYNC_FIT_THRESHOLDS`); every other field keeps SubLock's value. The
  grid holds 27 sets, SubLock's set among them. A set that equals a grid set in every field runs once.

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
- With no set accepted, the shipped set applies.
- An accepted set other than the shipped one applies only to cross-language pairs, that is, a reference language other
  than the candidate's. Same-language pairs always use the shipped set.

## 6. Helper tiers (`sync-helper-tiers`)

### 6.1 Settings

- Time family: the product's current time-family setting, frozen in v2 as it ships today: `DEFAULT_TIMING_SETTINGS` of
  `@repo/subtitle-core/timing/compare-cue-timings.js`. A file lies in a reference's time family when
  `compareCueTimings` with the file's cues as candidate cues and the reference's cues as reference cues gives
  `isSameTimeFamily: true`.
- Name key, one shared helper beside the release-name parser in `@repo/subtitle-core` (`toReleaseNameKey`):
  1. Lower-case the name.
  2. Drop one trailing extension that `RELEASE_FILE_EXTENSIONS` lists, through `dropFileExtension`.
  3. Turn every run of characters other than a–z and 0–9 into one space.
  4. Trim.

### 6.2 The chain

- Tier 1 in the chain is the hash tier. No corpus row carries a hash match, so the hash tier fires on no corpus video,
  and in this corpus the chain starts at exact release name.
- The chain: exact release name, then strict consensus, each on the videos the tiers before it left without a
  reference.

### 6.3 Exact release-name tier

- The reference is a helper file, or a candidate in the user's language, at least one of whose release names has the
  name key of the case's stream file name. Among several, the one with the most dialogue cues wins, then the lowest id.
- A video whose stream file name is missing, has an empty key, or is meaningless by the existing name rule
  (`isMeaninglessName`) has no exact release-name reference.

### 6.4 Strict consensus tier

It is tier 1's corroboration rule with the hash replaced by stricter corroboration. It is chosen once per video, as the
product chooses it.

- Every helper file is a possible reference.
- Its corroborators are the other helper files and the user-language candidates that `compareCueTimings` puts in its
  time family. A file with the reference's content key never corroborates.
- A helper file qualifies when it has at least one user-language corroborator and at least _m_ corroborators in all.
  _m_ is measured at 1, 2 and 3; those are family sizes 2, 3 and 4 with the reference counted.
- Among the qualifying files, the one with the most corroborators wins, then the most dialogue cues, then the lowest
  id.
- The comparison uses the product's current time-family setting, frozen in v2 as it ships today (§6.1). The tighter
  start tolerance from the ranking eval is reported as a sensitivity line (§8) and decides nothing.

### 6.5 Tier jobs and verdicts

- A tier's jobs are those of §1.3, one run, with text.
- Tier jobs are judged with the set each pair would get: a cross-language pair gets the accepted set of §5 when one is
  accepted; every other pair gets the shipped set.
- An added result: a tier job that is `synced` and not wrong (§3.10). A tier runs only on the videos the tiers before
  it left without a reference, so each such job is a result over the tiers before it.

### 6.6 Ship rule per tier, on the chain

- Confident-wrong is at most 2 % (0.02) of its synced verdicts.
- It adds at least one result over the tiers before it.
- Both must hold on all videos, and on passed-audit videos whenever that set has a synced verdict for the tier.
  Passed-audit videos are those whose `truthAudit.status` is `passed`. Without a synced verdict there, the passed-audit
  column is undefined (§3.11) and does not block the tier.
- Consensus ships at its smallest passing _m_; with none, it does not ship.

### 6.7 A tier the engine never answered

A tier whose every job failed in the engine is not scored: the report prints `not scored` with its first failure
message, and the tier does not ship. The threshold results and the other tiers' results still stand.

### 6.8 Descriptive lines

These decide nothing:

- each tier alone, scored on every video where it picks a reference, whatever the tiers before it give;
- v1's `fits-text` line: the `fits-text` jobs of §1.2, scored as v1 scores tier 1.

## 7. Download cap (`sync-helper-tiers`)

- The chain is scored again when only the first N helper files of a case, in manifest order, exist, for N = 3, 5 and 10. Each run judges its tier jobs with the set chosen at N = 10 (§5).
- A run's ship decisions are, per tier, whether it ships, and for consensus the _m_ it ships at.
- The cap is the smallest N whose ship decisions equal those at N = 10.

## 8. Diagnostics (`sync-helper-tiers`)

These decide nothing.

- Time-family sensitivity: the strict consensus picks at each _m_ again with a start tolerance of 100 ms and a matched
  share of 0.8, the other fields of the product setting unchanged; the report gives the videos whose pick changes.
- Per video, the count of unsynced `helper` jobs per failed gate (`failedGates` of `checkSyncFit`).
- The hashless key check line: "The player-request dataset holds no stream with both a torrent title and a file name,
  so the hashless key check cannot run."

## 9. Corpus limits (printed in every sync report)

- Piecewise (`steps`) results rest on two candidates and on synthetic tests.
- Videos whose truth audit is `suspect`, and videos whose truth is a PGS timeline (`truth.kind` `pgs-timeline`), are
  named with their status in the per-video table.
- From the trial, not from a scored run: 12 cases; 8 have a fitting English file. V19's English files belong to another
  cut. V15's and V21's truths are suspect, and V15's is a PGS timeline. The one hash match sits on V25's twin.

## 10. Report format

- File: `apps/eval/reports/<YYYY-MM-DD>-sync-helper-tiers-<engine>.md`, committed.
- Header: this file's SHA-256, the corpus fingerprint, the SHA-256 of the helper dataset's `manifest.json`, the engine,
  the run count.
- Body, aggregates and video codes only: the chain table with its all-videos and passed-audit columns, the
  cross-language threshold table, the download-cap table, the diagnostics, the engine failures, the decisions their
  rules give, the per-video table and the corpus limits of §9.
- Never in any output: release names, file names, row ids, candidate ids, helper file ids, URLs, `auth=` tokens, raw
  hashes.
