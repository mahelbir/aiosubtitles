import {makeCandidate} from '../../../../packages/subtitle-core/tests/helpers/factories.js';

export const USER_CONFIG_ID = '6f1c2a4e-8b3d-4c7a-9e2f-1a2b3c4d5e6f';
export const INSTALL_CODE = 'Xq3vN8kLp2Rt7YwZ5mBc1A';
export const URL_CODE = `3fa9c2d1${'a'.repeat(56)}`;
export const BASE_URL = 'https://h';

export const makeRankedRow = (overrides = {}) => ({
  ...makeCandidate(),
  sitePartFileIds: [],
  totalScore: 0,
  confidenceWord: null,
  subtitleFileName: null,
  ...overrides,
});
