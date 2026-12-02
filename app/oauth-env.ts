import { readFileSync } from 'fs'
import { join } from 'path'
import { parseEnv } from 'util'

/**
 * OAuth credentials for the build, kept out of version control.
 *
 * `app-info.ts` runs at build time and turns these values into webpack
 * defines. They come from `.env.local` in the repository root (git-ignored,
 * see `.env.example`) or from the environment. There are deliberately no
 * built-in defaults: a missing value is the empty string, which the app treats
 * as "OAuth sign-in is not configured".
 *
 * Nothing in this file may log or throw with a credential value in the
 * message.
 */

const ClientIdKey = 'DESKTOP_OAUTH_CLIENT_ID'
const ClientSecretKey = 'DESKTOP_OAUTH_CLIENT_SECRET'

/**
 * Providers other than GitHub. Pro Max has no OAuth app registered for them, so
 * their sign-in is unavailable unless a value is supplied explicitly.
 */
const ThirdPartyProviders = ['BITBUCKET', 'GITLAB', 'CODEBERG', 'GITEA']

/** The environment as `process.loadEnvFile('.env.local')` would leave it. */
function readEnvWithLocalFile(
  rootDir: string,
  env: NodeJS.ProcessEnv
): Record<string, string | undefined> {
  let fileValues: Record<string, string | undefined> = {}
  try {
    fileValues = parseEnv(
      readFileSync(join(rootDir, '.env.local'), 'utf8')
    ) as Record<string, string | undefined>
  } catch (e) {
    // A missing .env.local is normal. Anything else (a directory, bad
    // permissions) is a setup mistake worth failing the build for; the error
    // names the file, never its contents.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw e
    }
  }

  // Like process.loadEnvFile, a variable that is already set wins over the
  // file, even when it is set to an empty string.
  const merged: Record<string, string | undefined> = { ...fileValues }
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) {
      merged[key] = value
    }
  }
  return merged
}

/**
 * Read the GitHub OAuth App's client ID and secret from `<rootDir>/.env.local`
 * and `env`. Variables already present in `env` are not overridden by the file,
 * matching `process.loadEnvFile`. `env` itself is never modified.
 */
export function loadOAuthEnv(
  rootDir: string,
  env: NodeJS.ProcessEnv
): { clientId: string; clientSecret: string } {
  const values = readEnvWithLocalFile(rootDir, env)
  return {
    clientId: values[ClientIdKey] ?? '',
    clientSecret: values[ClientSecretKey] ?? '',
  }
}

/**
 * The webpack defines for every OAuth constant, as source text (JSON strings).
 * A value that is not configured is the empty string `""`, never a fallback.
 */
export function getOAuthReplacements(
  rootDir: string,
  env: NodeJS.ProcessEnv
): Record<string, string> {
  const values = readEnvWithLocalFile(rootDir, env)
  const define = (key: string) => JSON.stringify(values[key] ?? '')

  const replacements: Record<string, string> = {
    __OAUTH_CLIENT_ID__: define(ClientIdKey),
    __OAUTH_SECRET__: define(ClientSecretKey),
  }
  for (const provider of ThirdPartyProviders) {
    replacements[`__OAUTH_CLIENT_ID_${provider}__`] = define(
      `${ClientIdKey}_${provider}`
    )
    replacements[`__OAUTH_SECRET_${provider}__`] = define(
      `${ClientSecretKey}_${provider}`
    )
  }
  return replacements
}
