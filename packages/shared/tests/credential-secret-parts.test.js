import {describe, expect, it} from 'vitest';
import {CredentialKind} from '../src/constants/credential.js';
import {getCredentialSecretParts} from '../src/lib/credential-secret-parts.js';

describe('getCredentialSecretParts', () => {
  it.each([
    [CredentialKind.API_KEY, ['apiKey']],
    [CredentialKind.ACCOUNT, ['username', 'password']],
    [CredentialKind.ACCESS_TOKEN, ['accessToken']],
  ])(
    'names the secret parts of %s',
    (credentialKind, credentialSecretParts) => {
      expect(getCredentialSecretParts(credentialKind)).toEqual(
        credentialSecretParts,
      );
    },
  );
});
