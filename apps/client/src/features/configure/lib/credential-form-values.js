import {getCredentialSecretParts} from '@repo/shared/lib/credential-secret-parts.js';

export function toBlankCredentialSecret(credentialKind) {
  return Object.fromEntries(
    getCredentialSecretParts(credentialKind).map(credentialSecretPart => [
      credentialSecretPart,
      '',
    ]),
  );
}

export function isCredentialEntered({credentialId, credentialSecret}) {
  return (
    credentialId !== undefined ||
    Object.values(credentialSecret).every(
      credentialSecretPart => credentialSecretPart.trim() !== '',
    )
  );
}

export function toCredentialFormValues({
  credentialId,
  subtitleSource,
  credentialKind,
  credentialSecret,
}) {
  return {
    ...(credentialId && {credentialId}),
    subtitleSource,
    credentialKind,
    credentialSecret: {
      ...toBlankCredentialSecret(credentialKind),
      ...credentialSecret,
    },
  };
}
