import { Account } from '../models/account'
import { getKeychainAppName } from './pro-max/keychain'

/** Get the auth key for the user. */
export function getKeyForAccount(account: Account): string {
  return getKeyForEndpoint(account.endpoint, account.login)
}

/** Get the auth key for the endpoint. */
export function getKeyForEndpoint(endpoint: string, login: string): string {
  // Don't modify this string! This is used for storing the password in the keychain
  return `${getKeychainAppName()} - ${endpoint} - ${login}`
}
