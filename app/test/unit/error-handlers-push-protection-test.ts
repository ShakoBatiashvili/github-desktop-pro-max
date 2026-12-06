import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { GitError as DugiteError } from 'dugite'
import { ErrorWithMetadata } from '../../src/lib/error-with-metadata'
import { GitError } from '../../src/lib/git/core'
import { CloningRepository } from '../../src/models/cloning-repository'
import { PopupDetail, PopupType } from '../../src/models/popup'
import { Repository } from '../../src/models/repository'
import type { Dispatcher } from '../../src/ui/dispatcher'
import { secretScanningPushProtectionErrorHandler } from '../../src/ui/dispatcher/error-handlers'

describe('Secret-scanning push protection errors', () => {
  for (const kind of ['repository', 'clone'] as const) {
    it(
      'carries the failed push repository when metadata identifies a ' + kind,
      async () => {
        const bypassURL = 'https://example.invalid/placeholder'
        const stderr = [
          'remote: —— Fixture Secret ——————————',
          'remote: locations:',
          'remote: - commit: ' + 'a'.repeat(40),
          'remote: path: fixture.txt:1',
          'remote: Resolve this finding at ' + bypassURL + ' to continue.',
        ].join('\n')
        const repository =
          kind === 'repository'
            ? new Repository('/fixtures/failed-push', 2, null, false)
            : new CloningRepository(
                '/fixtures/clone',
                'https://example.invalid/clone'
              )
        const gitError = new GitError(
          {
            path: repository.path,
            stdout: '',
            stderr,
            exitCode: 1,
            gitError: DugiteError.PushWithSecretDetected,
            gitErrorDescription: null,
          },
          ['push'],
          stderr
        )
        const error = new ErrorWithMetadata(gitError, { repository })
        const popups: PopupDetail[] = []
        const dispatcher = {
          incrementMetric() {},
          showPopup(popup: PopupDetail) {
            popups.push(popup)
          },
        } as unknown as Dispatcher

        assert.strictEqual(
          await secretScanningPushProtectionErrorHandler(error, dispatcher),
          null
        )
        assert.strictEqual(popups.length, 1)
        const popup = popups[0]
        assert.strictEqual(popup.type, PopupType.PushProtectionError)
        assert.strictEqual(
          popup.repository,
          kind === 'repository' ? repository : null
        )
        assert.deepStrictEqual(
          popup.secrets.map(secret => secret.id),
          ['placeholder']
        )
      }
    )
  }
})
