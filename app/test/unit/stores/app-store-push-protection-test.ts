import assert from 'node:assert/strict'
import { after, afterEach, beforeEach, describe, it } from 'node:test'
import type { Repository } from '../../../src/models/repository'
import {
  createWorkspaceAppStore,
  IWorkspaceHarness,
  restoreWorkspaceHarnessMocks,
} from '../../helpers/app-store-workspace-harness'

describe('AppStore push protection', () => {
  let harness: IWorkspaceHarness
  let failedRepository: Repository

  beforeEach(async () => {
    harness = await createWorkspaceAppStore()
    const { Repository } = await import('../../../src/models/repository')
    const { gitHubRepoFixture } = await import(
      '../../helpers/github-repo-builder'
    )
    harness.appStore['selectedRepository'] = new Repository(
      '/fixtures/focused',
      1,
      gitHubRepoFixture({ owner: 'example', name: 'focused' }),
      false
    )
    failedRepository = new Repository(
      '/fixtures/failed-push',
      2,
      gitHubRepoFixture({ owner: 'example', name: 'failed-push' }),
      false
    )
  })

  afterEach(async () => {
    try {
      await harness.settle()
    } finally {
      harness.dispose()
    }
  })

  after(() => restoreWorkspaceHarnessMocks())

  it('uses the repository of the failed push after focus has moved', async t => {
    const { BypassReason } = await import(
      '../../../src/ui/secret-scanning/bypass-push-protection-dialog'
    )
    const { appStore } = harness
    const seen = new Array<number>()
    t.mock.method(
      appStore,
      '_ensureRepositoryAccount',
      async (repository: Repository) => {
        seen.push(repository.id)
        return undefined
      }
    )

    assert.strictEqual(
      await appStore._createPushProtectionBypass(
        failedRepository,
        BypassReason.FalsePositive,
        'fixture',
        'https://example.invalid/fixture'
      ),
      null
    )
    assert.deepStrictEqual(seen, [failedRepository.id])
  })

  it('returns null without looking up an account when the repository is missing', async t => {
    const { BypassReason } = await import(
      '../../../src/ui/secret-scanning/bypass-push-protection-dialog'
    )
    const { appStore } = harness
    const ensureAccount = t.mock.method(
      appStore,
      '_ensureRepositoryAccount',
      async () => undefined
    )
    const logged = t.mock.method(
      log,
      'error',
      (..._messages: ReadonlyArray<unknown>) => {}
    )

    assert.strictEqual(
      await appStore._createPushProtectionBypass(
        null,
        BypassReason.FalsePositive,
        'fixture',
        'https://example.invalid/fixture'
      ),
      null
    )
    assert.strictEqual(ensureAccount.mock.callCount(), 0)
    assert.strictEqual(logged.mock.callCount(), 1)
    assert.match(
      String(logged.mock.calls[0].arguments[0]),
      /No GitHub repository for the failed push/
    )
  })
})
