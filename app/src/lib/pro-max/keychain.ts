/**
 * Names under which GitHub Desktop Pro Max stores secrets in the OS keychain.
 *
 * They are deliberately different from the service names of GitHub Desktop
 * (`GitHub Desktop`, `GitHub Desktop Dev`) and of the fork this app grew from,
 * so that the apps can share a machine without one reading, overwriting or
 * deleting the other's saved sign-ins, SSH passphrases or API keys. Every
 * keychain service name in the app must start with {@link getKeychainAppName}.
 *
 * Don't change these strings: existing installs find their stored secrets by
 * them.
 */

/** The service-name prefix of production builds. */
export const KeychainServicePrefix = 'GitHub Desktop Pro Max'

/**
 * The service-name prefix of this build: development builds get their own so
 * that they never touch the secrets of an installed production build.
 *
 * Evaluated when called, not at module load.
 */
export function getKeychainAppName(): string {
  return __DEV__ ? `${KeychainServicePrefix} Dev` : KeychainServicePrefix
}
