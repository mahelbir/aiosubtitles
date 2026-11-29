import {SubtitleNotePlacement} from '@repo/shared/constants/subtitle-note.js';
import {parseReleaseName} from '@repo/subtitle-core/release-name/parse-release-name.js';
import {
  compareScoreBreakdowns,
  scoreSubtitleCandidate,
} from '@repo/subtitle-core/scoring/score-candidate.js';
import {
  mergeSubtitleNoteFlags,
  readShownPlacementRank,
  readSubtitleNotePlacement,
} from '@repo/subtitle-core/scoring/subtitle-note-placement.js';
import {getContentGroups} from '../corpus/content-groups.js';
import {normalizeScore} from '../metrics/metric-math.js';
import {buildEvalVideoContext} from './build-eval-candidates.js';

export const DROPPED_GROUP_SCORE = -Infinity;

export const toListTimeCandidate = candidate => ({
  ...candidate,
  fileFacts: null,
  referenceComparison: null,
});

const buildMember = ({poolRow, candidate, video, toRankingCandidate}) => {
  const rankingCandidate = toRankingCandidate(candidate);
  return {
    servedIndex: poolRow.servedIndex,
    candidate: rankingCandidate,
    candidateReleases: rankingCandidate.releaseNames.map(releaseName =>
      parseReleaseName(releaseName),
    ),
    video,
  };
};

export const buildRankingGroups = ({
  evalCase,
  candidates,
  video = buildEvalVideoContext(evalCase),
  toRankingCandidate = toListTimeCandidate,
}) => {
  const namedPoolRows = evalCase.poolRows.filter(
    poolRow => poolRow.candidateId !== null,
  );
  const memberByServedIndex = new Map(
    namedPoolRows.map((poolRow, candidateIndex) => [
      poolRow.servedIndex,
      buildMember({
        poolRow,
        candidate: candidates[candidateIndex],
        video,
        toRankingCandidate,
      }),
    ]),
  );
  const toMembers = poolRows =>
    poolRows.map(poolRow => memberByServedIndex.get(poolRow.servedIndex));
  const validCandidateIds = new Set(
    evalCase.candidates
      .filter(candidate => candidate.isValid === true)
      .map(candidate => candidate.candidateId),
  );
  return [
    ...getContentGroups(evalCase).map(({groupClass, poolRows}) => ({
      groupClass,
      isValid: true,
      members: toMembers(poolRows),
    })),
    ...namedPoolRows
      .filter(poolRow => !validCandidateIds.has(poolRow.candidateId))
      .map(poolRow => ({
        groupClass: null,
        isValid: false,
        members: toMembers([poolRow]),
      })),
  ];
};

const normalizeBreakdown = scoreBreakdown => ({
  ...scoreBreakdown,
  totalScore: normalizeScore(scoreBreakdown.totalScore),
  priorityVector:
    scoreBreakdown.priorityVector?.map(priorityPoints =>
      normalizeScore(priorityPoints),
    ) ?? null,
  tierScore:
    scoreBreakdown.tierScore == null
      ? null
      : normalizeScore(scoreBreakdown.tierScore),
});

const pickBestBreakdown = ({members, scoreTable}) =>
  members
    .map(({candidate, candidateReleases, video}) =>
      scoreSubtitleCandidate({
        candidate,
        candidateReleases,
        video,
        scoreTable,
      }),
    )
    .filter(scoreBreakdown => scoreBreakdown.hardRejectReason == null)
    .map(normalizeBreakdown)
    .reduce(
      (bestBreakdown, scoreBreakdown) =>
        bestBreakdown === null ||
        compareScoreBreakdowns(scoreBreakdown, bestBreakdown) < 0
          ? scoreBreakdown
          : bestBreakdown,
      null,
    );

const compareWorseFirst = (first, second) =>
  second.placementRank - first.placementRank ||
  compareScoreBreakdowns(second.bestBreakdown, first.bestBreakdown);

const assignDenseRanks = keptEntries => {
  const rankByEntry = new Map();
  let denseRank = 0;
  keptEntries
    .toSorted(compareWorseFirst)
    .forEach((entry, entryIndex, worstFirst) => {
      if (
        entryIndex > 0 &&
        compareWorseFirst(worstFirst[entryIndex - 1], entry) !== 0
      ) {
        denseRank += 1;
      }
      rankByEntry.set(entry, denseRank);
    });
  return rankByEntry;
};

const readGroupPlacement = (members, subtitleNotePlacements) =>
  subtitleNotePlacements === undefined
    ? SubtitleNotePlacement.NORMAL
    : readSubtitleNotePlacement({
        noteFlags: mergeSubtitleNoteFlags(
          members.map(({candidate}) => candidate),
        ),
        subtitleNotePlacements,
      });

export const rankGroupsForTable = ({
  groups,
  scoreTable,
  subtitleNotePlacements,
}) => {
  const entries = groups.map(group => {
    const groupPlacement = readGroupPlacement(
      group.members,
      subtitleNotePlacements,
    );
    return {
      group,
      placementRank: readShownPlacementRank(groupPlacement),
      bestBreakdown:
        groupPlacement === SubtitleNotePlacement.HIDE
          ? null
          : pickBestBreakdown({members: group.members, scoreTable}),
    };
  });
  const rankByEntry = assignDenseRanks(
    entries.filter(entry => entry.bestBreakdown !== null),
  );
  return entries.map(entry => ({
    groupClass: entry.group.groupClass,
    groupScore: rankByEntry.get(entry) ?? DROPPED_GROUP_SCORE,
    isValid: entry.group.isValid,
  }));
};

export const rankGroupsByServedOrder = ({groups}) =>
  groups.map(({groupClass, isValid, members}) => ({
    groupClass,
    groupScore: -(Math.min(...members.map(member => member.servedIndex)) + 1),
    isValid,
  }));
