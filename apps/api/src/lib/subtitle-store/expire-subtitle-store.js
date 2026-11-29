import {Op} from 'sequelize';
import {sequelize} from '../../db/index.js';
import {SubtitleFile} from '../../db/models/subtitle-file.js';
import {SubtitleReferenceComparison} from '../../db/models/subtitle-reference-comparison.js';
import {SubtitleVideoCandidate} from '../../db/models/subtitle-video-candidate.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {dbUtils} from '../../db/utils.js';

const SUBTITLE_STORE_EXPIRY_BATCH_SIZE = 1000;

const storedBytesColumn = () =>
  sequelize.fn('octet_length', sequelize.col('file_content'));

const toSubtitleIds = subtitleFiles =>
  subtitleFiles.map(({subtitleId}) => subtitleId);

export async function expireSubtitleStore({
  now,
  videoCandidateTtl,
  subtitleFileTtl,
  subtitleFileStoreSizeMax,
}) {
  const candidateCutoff = toCutoff(now, videoCandidateTtl);
  const [expiredCandidateCount, expiredFileCount] = await Promise.all([
    expireVideoCandidates(candidateCutoff),
    expireSubtitleFiles(toCutoff(now, subtitleFileTtl)),
  ]);
  const trimmedFileCount = await trimSubtitleFileStore(
    subtitleFileStoreSizeMax,
  );
  const deletedSubtitleCount = await deleteOrphanSubtitles(candidateCutoff);
  return {
    expiredCandidateCount,
    expiredFileCount,
    trimmedFileCount,
    deletedSubtitleCount,
  };
}

function toCutoff(now, ttl) {
  return new Date(now.getTime() - ttl * 1000);
}

async function deleteInBatches(deleteBatch) {
  let deletedCount = 0;
  for (;;) {
    const {matchedCount, batchDeletedCount} = await deleteBatch();
    deletedCount += batchDeletedCount;
    if (matchedCount < SUBTITLE_STORE_EXPIRY_BATCH_SIZE) {
      return deletedCount;
    }
  }
}

function expireVideoCandidates(lastSeenCutoff) {
  return deleteInBatches(async () => {
    const batchDeletedCount = await SubtitleVideoCandidate.destroy({
      where: {candidateLastSeenAt: {[Op.lt]: lastSeenCutoff}},
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
    });
    return {matchedCount: batchDeletedCount, batchDeletedCount};
  });
}

function expireSubtitleFiles(lastUseCutoff) {
  const expiryWhere = {fileLastUsedAt: {[Op.lt]: lastUseCutoff}};
  return deleteInBatches(async () => {
    const subtitleFiles = await SubtitleFile.findAll({
      attributes: ['subtitleId'],
      where: expiryWhere,
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
      raw: true,
    });
    return {
      matchedCount: subtitleFiles.length,
      batchDeletedCount: await deleteSubtitleFiles({
        ...expiryWhere,
        subtitleId: toSubtitleIds(subtitleFiles),
      }),
    };
  });
}

async function trimSubtitleFileStore(storeSizeMax) {
  let excessBytes = (await readStoredFileBytes()) - storeSizeMax;
  let trimmedCount = 0;
  while (excessBytes > 0) {
    const subtitleFiles = await SubtitleFile.findAll({
      attributes: ['subtitleId', [storedBytesColumn(), 'storedBytes']],
      order: [
        ['fileLastUsedAt', 'ASC'],
        ['subtitleId', 'ASC'],
      ],
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
      raw: true,
    });
    if (subtitleFiles.length === 0) {
      return trimmedCount;
    }
    const trimmedSubtitleIds = [];
    for (const {subtitleId, storedBytes} of subtitleFiles) {
      if (excessBytes <= 0) {
        break;
      }
      trimmedSubtitleIds.push(subtitleId);
      excessBytes -= storedBytes;
    }
    trimmedCount += await deleteSubtitleFiles({subtitleId: trimmedSubtitleIds});
  }
  return trimmedCount;
}

async function readStoredFileBytes() {
  const [{storedBytes}] = await SubtitleFile.findAll({
    attributes: [[sequelize.fn('SUM', storedBytesColumn()), 'storedBytes']],
    raw: true,
  });
  return Number(storedBytes ?? 0);
}

async function deleteSubtitleFiles(fileWhere) {
  if (fileWhere.subtitleId.length === 0) {
    return 0;
  }
  return sequelize.transaction(async transaction => {
    const subtitleIds = toSubtitleIds(
      await SubtitleFile.findAllLocked(
        {attributes: ['subtitleId'], where: fileWhere, raw: true},
        transaction,
      ),
    );
    if (subtitleIds.length === 0) {
      return 0;
    }
    await SubtitleReferenceComparison.destroy({
      where: {
        [Op.or]: [
          {candidateSubtitleId: subtitleIds},
          {referenceSubtitleId: subtitleIds},
        ],
      },
      transaction,
    });
    return SubtitleFile.destroy({
      where: {subtitleId: subtitleIds},
      transaction,
    });
  });
}

function deleteOrphanSubtitles(metadataCutoff) {
  const orphanWhere = {
    [Op.and]: [
      {siteMetadataUpdatedAt: {[Op.lt]: metadataCutoff}},
      dbUtils.relatedNone(
        {target: SubtitleVideoCandidate, foreignKey: 'subtitleId'},
        Subtitle,
      ),
      dbUtils.relatedNone(
        {target: SubtitleFile, foreignKey: 'subtitleId'},
        Subtitle,
      ),
    ],
  };
  return deleteInBatches(async () => {
    const subtitles = await Subtitle.findAll({
      attributes: ['id'],
      where: orphanWhere,
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
      raw: true,
    });
    return {
      matchedCount: subtitles.length,
      batchDeletedCount: await deleteSubtitles({
        ...orphanWhere,
        id: dbUtils.getIds(subtitles),
      }),
    };
  });
}

async function deleteSubtitles(subtitleWhere) {
  if (subtitleWhere.id.length === 0) {
    return 0;
  }
  return sequelize.transaction(async transaction => {
    const subtitleIds = dbUtils.getIds(
      await Subtitle.findAllLocked(
        {attributes: ['id'], where: subtitleWhere, raw: true},
        transaction,
      ),
    );
    if (subtitleIds.length === 0) {
      return 0;
    }
    return Subtitle.destroy({where: {id: subtitleIds}, transaction});
  });
}
