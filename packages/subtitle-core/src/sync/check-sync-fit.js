import {sumBy} from 'es-toolkit';
import {SubtitleSyncFitGate} from '../constants/subtitle-core-enums.js';
import {
  activityReferenceOf,
  activityScoreAgainst,
  identityScanAgainst,
} from './cue-activity.js';
import {alignCueGroups, cueGroupStatsOf} from './cue-groups.js';
import {selectDialogueCues} from './dialogue-cues.js';

export const SUBTITLE_SYNC_FIT_THRESHOLDS = {
  dialogueLength: {lineCount: 20, durationMs: 60_000},
  activityFinal: 0.78,
  peakMargin: 0.02,
  coverage: 0.84,
  meanGroupCost: 2.35,
  slices: {sliceCount: 6, coverage: 0.72, cost: 1.35, medianResidualMs: 750},
  residualP90Ms: 500,
};

const ACTIVITY_FINAL_BIN_MS = 100;
const WHOLE_TIMELINE_SPANS = [{fromMs: 0, toMs: Infinity}];

const hasDialogueLength = (dialogueCues, {lineCount, durationMs}) =>
  dialogueCues.length >= lineCount &&
  sumBy(dialogueCues, cue => cue.endMs - cue.startMs) >= durationMs;

const isSlicePassed = (cueGroupSlice, sliceThresholds) =>
  cueGroupSlice.coverage >= sliceThresholds.coverage &&
  cueGroupSlice.cost <= sliceThresholds.cost &&
  cueGroupSlice.medianResidualMs !== null &&
  cueGroupSlice.medianResidualMs <= sliceThresholds.medianResidualMs;

export const checkSyncFit = ({
  correctedCues,
  referenceCues,
  hasReferenceText,
  thresholds,
}) => {
  const candidateDialogueCues = selectDialogueCues(correctedCues, {
    hasText: true,
  });
  const referenceDialogueCues = selectDialogueCues(referenceCues, {
    hasText: hasReferenceText,
  });
  const {coverage, meanGroupCost, slices, residualP50Ms, residualP90Ms} =
    cueGroupStatsOf(
      alignCueGroups(candidateDialogueCues, referenceDialogueCues),
      {
        candidateCount: candidateDialogueCues.length,
        sliceCount: thresholds.slices.sliceCount,
      },
    );
  const activityReference = activityReferenceOf(
    referenceDialogueCues,
    WHOLE_TIMELINE_SPANS,
  );
  const {score: activityFinal} = activityScoreAgainst(
    candidateDialogueCues,
    activityReference,
    {binMs: ACTIVITY_FINAL_BIN_MS, shiftMs: 0},
  );
  const {peakMargin} = identityScanAgainst(
    candidateDialogueCues,
    activityReference,
  );
  const gateChecks = [
    [
      SubtitleSyncFitGate.DIALOGUE_LENGTH,
      hasDialogueLength(candidateDialogueCues, thresholds.dialogueLength) &&
        hasDialogueLength(referenceDialogueCues, thresholds.dialogueLength),
    ],
    [
      SubtitleSyncFitGate.ACTIVITY_FINAL,
      activityFinal >= thresholds.activityFinal,
    ],
    [SubtitleSyncFitGate.PEAK_MARGIN, peakMargin >= thresholds.peakMargin],
    [SubtitleSyncFitGate.COVERAGE, coverage >= thresholds.coverage],
    [
      SubtitleSyncFitGate.MEAN_GROUP_COST,
      meanGroupCost <= thresholds.meanGroupCost,
    ],
    [
      SubtitleSyncFitGate.SLICES,
      slices.length > 0 &&
        slices.every(cueGroupSlice =>
          isSlicePassed(cueGroupSlice, thresholds.slices),
        ),
    ],
    [
      SubtitleSyncFitGate.RESIDUAL_P90,
      residualP90Ms !== null && residualP90Ms <= thresholds.residualP90Ms,
    ],
  ];
  const failedGates = gateChecks
    .filter(([, isGatePassed]) => !isGatePassed)
    .map(([syncFitGate]) => syncFitGate);
  return {
    isSynced: failedGates.length === 0,
    coverage,
    meanGroupCost,
    residualP50Ms,
    residualP90Ms,
    failedGates,
  };
};
