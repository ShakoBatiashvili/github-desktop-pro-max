/**
 * Whether new OAuth authorizations should request short-lived (expiring) user
 * tokens.
 *
 * GitHub Desktop Pro Max never does. Its OAuth App has "Expire user access
 * tokens" turned off, so sign-in asks for plain long-lived tokens and this
 * resolves false without any network request. The refresh-token handling in
 * `oauth-token.ts` and `accounts-store.ts` stays in the tree so expiring tokens
 * can be switched on later by changing this function and the OAuth App setting.
 *
 * The signature is async and takes the endpoint only so callers stay unchanged.
 */
export async function shouldRequestShortLivedTokens(
  _endpoint: string
): Promise<boolean> {
  return false
}
