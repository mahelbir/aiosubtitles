import {describe, expect, it} from 'vitest';
import {getScopeWith, getTestApp} from '../helpers/app.js';

describe('OpenAPI document', () => {
  it('matches the recorded contract', async () => {
    await getTestApp();
    expect(getScopeWith('swagger').swagger()).toMatchSnapshot();
  });

  it('marks every operation outside the public set as requiring a credential', async () => {
    await getTestApp();
    const document = getScopeWith('swagger').swagger();
    const open = [];
    for (const [path, operations] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(operations)) {
        if (!operation.security || operation.security.length === 0) {
          open.push(`${method.toUpperCase()} ${path}`);
        }
      }
    }
    expect(open.toSorted()).toEqual([
      'GET /',
      'GET /addon/{userConfigId}/{installCode}/configure',
      'GET /addon/{userConfigId}/{installCode}/manifest.json',
      'GET /addon/{userConfigId}/{installCode}/subtitle-files/{videoId}/{urlCode}.{fileExtension}',
      'GET /addon/{userConfigId}/{installCode}/subtitle-notices/{noticeName}.srt',
      'GET /addon/{userConfigId}/{installCode}/subtitle-sync-files/{videoId}/{urlCode}/{referenceUrlCode}.{fileExtension}',
      'GET /addon/{userConfigId}/{installCode}/subtitles/{type}/{videoId}.json',
      'GET /addon/{userConfigId}/{installCode}/subtitles/{type}/{videoId}/{extra}.json',
      'GET /api/subtitle-sources',
      'GET /manifest.json',
      'POST /api/user-configs',
      'POST /api/user-configs/{userConfigId}/sessions',
    ]);
  });
});
