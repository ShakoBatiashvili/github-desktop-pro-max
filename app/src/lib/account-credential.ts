import { IOAuthToken, isToken } from './oauth-token'

const prefix = 'github-desktop-oauth:'

/** A null credential represents missing or previously invalidated credentials. */
export type AccountCredential =
  | (IOAuthToken & { readonly signInId?: string })
  | null

/** Older credentials have no sign-in id, so only an exact token identifies them. */
export function isSameSignIn(
  left: AccountCredential,
  right: AccountCredential
): boolean {
  return (
    left !== null &&
    right !== null &&
    (left.signInId !== undefined || right.signInId !== undefined
      ? left.signInId !== undefined && left.signInId === right.signInId
      : left.accessToken === right.accessToken)
  )
}

/** Store the entire rotating pair in one secure-store item. */
export function serializeAccountCredential(
  credential: AccountCredential
): string {
  if (credential?.signInId !== undefined) {
    return prefix + JSON.stringify({ version: 2, credential })
  }
  return credential !== null && credential.refreshToken === undefined
    ? credential.accessToken
    : prefix + JSON.stringify({ version: 1, credential })
}

/** Read legacy tokens and versioned credentials without exposing malformed data. */
export function deserializeStoredAccountCredential(
  value: string | null
): AccountCredential {
  if (!value) {
    return null
  }
  if (!value.startsWith(prefix)) {
    return { accessToken: value }
  }

  try {
    const record: unknown = JSON.parse(value.slice(prefix.length))
    if (
      typeof record === 'object' &&
      record !== null &&
      'version' in record &&
      (record.version === 1 || record.version === 2) &&
      'credential' in record
    ) {
      const credential = record.credential
      if (record.version === 1 && credential === null) {
        return null
      }
      if (
        typeof credential === 'object' &&
        credential !== null &&
        'accessToken' in credential &&
        isToken(credential.accessToken)
      ) {
        const refreshToken =
          'refreshToken' in credential ? credential.refreshToken : undefined
        const signInId =
          'signInId' in credential ? credential.signInId : undefined
        const expiresAt =
          'expiresAt' in credential ? credential.expiresAt : undefined
        const refreshTokenExpiresAt =
          'refreshTokenExpiresAt' in credential
            ? credential.refreshTokenExpiresAt
            : undefined
        const validVersion =
          record.version === 1
            ? isToken(refreshToken)
            : typeof signInId === 'string' &&
              /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(signInId) &&
              (refreshToken === undefined || isToken(refreshToken))
        if (
          validVersion &&
          validExpiry(expiresAt) &&
          validExpiry(refreshTokenExpiresAt)
        ) {
          return {
            accessToken: credential.accessToken,
            ...(typeof refreshToken === 'string' ? { refreshToken } : {}),
            ...(refreshToken !== undefined || expiresAt !== undefined
              ? { expiresAt }
              : {}),
            ...(refreshToken !== undefined ||
            refreshTokenExpiresAt !== undefined
              ? { refreshTokenExpiresAt }
              : {}),
            ...(record.version === 2 && typeof signInId === 'string'
              ? { signInId }
              : {}),
          }
        }
      }
    }
  } catch {
    // Never include the secure-store contents in an exception.
  }
  throw new Error(
    'Unable to read stored OAuth credentials. Please sign in again.'
  )
}

/** Read the OAuth fields without the secure-store sign-in metadata. */
export function deserializeAccountCredential(
  value: string | null
): IOAuthToken | null {
  const stored = deserializeStoredAccountCredential(value)
  if (stored?.signInId === undefined) {
    return stored
  }
  const credential = { ...stored }
  delete credential.signInId
  return credential
}

function validExpiry(value: unknown): value is number | undefined {
  return (
    value === undefined ||
    (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
  )
}
