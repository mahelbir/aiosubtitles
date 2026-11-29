import {CredentialKind} from '../constants/credential.js';

export function getCredentialSecretParts(credentialKind) {
  return CredentialKind.item(credentialKind).credentialSecretParts;
}
