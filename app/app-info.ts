import { join } from 'path'
import { getSHA } from './git-info'
import { getOAuthReplacements } from './oauth-env'
import { getChannel } from '../script/dist-info'
import { version, productName } from './package.json'

const channel = getChannel()
const repositoryRoot = join(__dirname, '..')

const s = JSON.stringify

export function getReplacements() {
  const isDevBuild = channel === 'development'

  return {
    // Client IDs and secrets come from .env.local (git-ignored) or the
    // environment. A missing value is an empty string, never a fallback.
    ...getOAuthReplacements(repositoryRoot, process.env),
    __DARWIN__: process.platform === 'darwin',
    __WIN32__: process.platform === 'win32',
    __LINUX__: process.platform === 'linux',
    __FLATPAK__:
      process.platform === 'linux' && process.env.FLATPAK_ID !== undefined,
    __APP_NAME__: s(productName),
    __APP_VERSION__: s(process.env.APP_VERSION ?? version),
    __DEV__: isDevBuild,
    __RELEASE_CHANNEL__: s(channel),
    __SHA__: s(getSHA()),
    'process.platform': s(process.platform),
    'process.env.NODE_ENV': s(process.env.NODE_ENV || 'development'),
    'process.env.TEST_ENV': s(process.env.TEST_ENV),
  }
}
