import {Op} from 'sequelize';
import {sequelize} from '../../db/index.js';
import {SubtitleFile} from '../../db/models/subtitle-file.js';
import {SubtitleReferenceComparison} from '../../db/models/subtitle-reference-comparison.js';
import {SubtitleSyncMap} from '../../db/models/subtitle-sync-map.js';
import {SubtitleVideoCandidate} from '../../db/models/subtitle-video-candidate.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {dbUtils} from '../../db/utils.js';

const SUBTITLE_STORE_EXPIRY_BATCH_SIZE = 1000;
const SUBTITLE_FILE_STORE_TRIM_LOCK = 'subtitle-file-store-trim';

const storedBytesColumn = () =>
  sequelize.fn('octet_length', sequelize.col('file_content'));

const toSubtitleIds = subtitleFiles =>
  subtitleFiles.map(({subtitleId}) => subtitleId);

export async function expireSubtitleStore({
  now,
  signal,
  subtitleCandidateStoreTtl,
  subtitleFileStoreTtl,
  subtitleFileStoreSizeMax,
}) {
  const candidateCutoff = toCutoff(now, subtitleCandidateStoreTtl);
  const [expiredCandidateCount, expiredFileCount] = await Promise.all([
    expireVideoCandidates(candidateCutoff, signal),
    expireSubtitleFiles(toCutoff(now, subtitleFileStoreTtl), signal),
  ]);
  const trimmedFileCount = await trimSubtitleFileStore(
    subtitleFileStoreSizeMax,
    signal,
  );
  const deletedSubtitleCount = await deleteOrphanSubtitles(
    candidateCutoff,
    signal,
  );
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

async function deleteInBatches(signal, deleteBatch) {
  let deletedCount = 0;
  for (;;) {
    signal?.throwIfAborted();
    const batchDeletedCount = await deleteBatch();
    if (batchDeletedCount === 0) {
      return deletedCount;
    }
    deletedCount += batchDeletedCount;
  }
}

function expireVideoCandidates(lastSeenCutoff, signal) {
  const expiryWhere = {candidateLastSeenAt: {[Op.lt]: lastSeenCutoff}};
  return deleteInBatches(signal, async () => {
    const candidates = await SubtitleVideoCandidate.findAll({
      attributes: ['videoId', 'subtitleId'],
      where: expiryWhere,
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
      raw: true,
    });
    if (candidates.length === 0) {
      return 0;
    }
    return SubtitleVideoCandidate.destroy({
      where: {...expiryWhere, [Op.or]: candidates},
    });
  });
}

function expireSubtitleFiles(lastUseCutoff, signal) {
  const expiryWhere = {fileLastUsedAt: {[Op.lt]: lastUseCutoff}};
  return deleteInBatches(signal, async () => {
    const subtitleFiles = await SubtitleFile.findAll({
      attributes: ['subtitleId'],
      where: expiryWhere,
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
      raw: true,
    });
    return sequelize.transaction(transaction =>
      deleteSubtitleFiles(
        {...expiryWhere, subtitleId: toSubtitleIds(subtitleFiles)},
        transaction,
      ),
    );
  });
}

function trimSubtitleFileStore(storeSizeMax, signal) {
  return deleteInBatches(signal, () =>
    sequelize.transaction(async transaction => {
      await dbUtils.takeAdvisoryLock(
        SUBTITLE_FILE_STORE_TRIM_LOCK,
        transaction,
      );
      let excessBytes = (await readStoredFileBytes(transaction)) - storeSizeMax;
      if (excessBytes <= 0) {
        return 0;
      }
      const subtitleFiles = await SubtitleFile.findAll({
        attributes: ['subtitleId', [storedBytesColumn(), 'storedBytes']],
        order: [
          ['fileLastUsedAt', 'ASC'],
          ['subtitleId', 'ASC'],
        ],
        limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
        raw: true,
        transaction,
      });
      const trimmedSubtitleIds = [];
      for (const {subtitleId, storedBytes} of subtitleFiles) {
        if (excessBytes <= 0) {
          break;
        }
        trimmedSubtitleIds.push(subtitleId);
        excessBytes -= storedBytes;
      }
      return deleteSubtitleFiles({subtitleId: trimmedSubtitleIds}, transaction);
    }),
  );
}

async function readStoredFileBytes(transaction) {
  const [{storedBytes}] = await SubtitleFile.findAll({
    attributes: [[sequelize.fn('SUM', storedBytesColumn()), 'storedBytes']],
    raw: true,
    transaction,
  });
  return Number(storedBytes ?? 0);
}

async function deleteSubtitleFiles(fileWhere, transaction) {
  if (fileWhere.subtitleId.length === 0) {
    return 0;
  }
  const subtitleIds = toSubtitleIds(
    await SubtitleFile.findAllLocked(
      {attributes: ['subtitleId'], where: fileWhere, raw: true},
      transaction,
    ),
  );
  if (subtitleIds.length === 0) {
    return 0;
  }
  const pairWhere = {
    [Op.or]: [
      {candidateSubtitleId: subtitleIds},
      {referenceSubtitleId: subtitleIds},
    ],
  };
  await Promise.all([
    SubtitleReferenceComparison.destroy({where: pairWhere, transaction}),
    SubtitleSyncMap.destroy({where: pairWhere, transaction}),
  ]);
  return SubtitleFile.destroy({where: {subtitleId: subtitleIds}, transaction});
}

function deleteOrphanSubtitles(metadataCutoff, signal) {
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
      noLivingPackCondition(),
    ],
  };
  return deleteInBatches(signal, async () => {
    const subtitles = await Subtitle.findAll({
      attributes: ['id'],
      where: orphanWhere,
      limit: SUBTITLE_STORE_EXPIRY_BATCH_SIZE,
      raw: true,
    });
    if (subtitles.length === 0) {
      return 0;
    }
    return sequelize.transaction(async transaction => {
      const subtitleIds = dbUtils.getIds(
        await Subtitle.findAllLocked(
          {
            attributes: ['id'],
            where: {...orphanWhere, id: dbUtils.getIds(subtitles)},
            raw: true,
          },
          transaction,
        ),
      );
      return subtitleIds.length === 0
        ? 0
        : Subtitle.destroy({where: {id: subtitleIds}, transaction});
    });
  });
}

function noLivingPackCondition() {
  const entry = dbUtils.quoteIdentifier(Subtitle.name);
  return sequelize.literal(
    `NOT EXISTS (SELECT 1 FROM ${dbUtils.quoteIdentifier(Subtitle.tableName)} pack` +
      ` WHERE ${entry}.archive_entry_path <> ''` +
      ` AND pack.subtitle_source = ${entry}.subtitle_source` +
      ` AND pack.site_file_id = ${entry}.site_file_id` +
      ` AND pack.archive_entry_path = '')`,
  );
}
