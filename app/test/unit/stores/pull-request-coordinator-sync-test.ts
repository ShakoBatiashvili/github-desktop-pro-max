import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import { PullRequestCoordinator } from '../../../src/lib/stores/pull-request-coordinator'
import {
  createTestPullRequestStore,
  createTestRepositoriesStore,
} from '../../helpers/app-store-test-harness'
import { gitHubRepoFixture } from '../../helpers/github-repo-builder'
import { Account } from '../../../src/models/account'
import {
  Repository,
  RepositoryWithGitHubRepository,
} from '../../../src/models/repository'

interface IFakeUpdater {
  readonly repository: RepositoryWithGitHubRepository
  readonly account: Account
  starts: number
  stops: number
}

/**
 * A coordinator whose updaters are recording fakes. `events` lists every
 * start and stop in order, as `start <repository id> <login>`.
 */
function createCoordinator(t: TestContext) {
  const repositoriesStore = createTestRepositoriesStore()
  t.mock.method(repositoriesStore, 'getAll', async () => [])
  const coordinator = new PullRequestCoordinator(
    createTestPullRequestStore(repositoriesStore),
    repositoriesStore
  )

  const updaters = new Array<IFakeUpdater>()
  const events = new Array<string>()
  coordinator['createUpdater'] = (
    repository: RepositoryWithGitHubRepository,
    account: Account
  ) => {
    const updater: IFakeUpdater = {
      repository,
      account,
      starts: 0,
      stops: 0,
    }
    updaters.push(updater)
    const name = `${repository.id} ${account.login}`
    return {
      start: () => {
        updater.starts++
        events.push(`start ${name}`)
      },
      stop: () => {
        updater.stops++
        events.push(`stop ${name}`)
      },
    }
  }

  const running = () =>
    updaters
      .filter(u => u.starts > u.stops)
      .map(u => `${u.repository.id} ${u.account.login}`)

  return { coordinator, updaters, events, running }
}

const account = (login: string, token = `${login}-token`) =>
  new Account(login, 'https://api.github.com', 'dotcom', token, [], '', 1, '')

const repository = (id: number, alias: string | null = null) =>
  new Repository(
    `/repositories/repo-${id}`,
    id,
    gitHubRepoFixture({ owner: 'octo', name: `repo-${id}` }),
    false,
    alias
  ) as RepositoryWithGitHubRepository

describe('PullRequestCoordinator.syncPullRequestUpdaters', () => {
  const alice = account('alice')
  const bob = account('bob')
  const a = repository(1)
  const b = repository(2)
  const c = repository(3)

  it('sync starts one updater per target', t => {
    const { coordinator, updaters, events, running } = createCoordinator(t)

    coordinator.syncPullRequestUpdaters([
      { repository: a, account: alice },
      { repository: b, account: bob },
      // A second target for the same repository id is ignored.
      { repository: a, account: bob },
    ])

    assert.deepStrictEqual(events, ['start 1 alice', 'start 2 bob'])
    assert.deepStrictEqual(running(), ['1 alice', '2 bob'])
    assert.strictEqual(updaters[0].repository, a)
    assert.strictEqual(updaters[0].account, alice)
  })

  it('sync stops updaters no longer targeted', t => {
    const { coordinator, events, running } = createCoordinator(t)
    coordinator.syncPullRequestUpdaters([
      { repository: a, account: alice },
      { repository: b, account: alice },
    ])

    coordinator.syncPullRequestUpdaters([
      { repository: b, account: alice },
      { repository: c, account: alice },
    ])
    assert.deepStrictEqual(running(), ['2 alice', '3 alice'])

    coordinator.syncPullRequestUpdaters([])
    assert.deepStrictEqual(running(), [])
    assert.deepStrictEqual(events, [
      'start 1 alice',
      'start 2 alice',
      // What goes away stops before anything new starts.
      'stop 1 alice',
      'start 3 alice',
      'stop 2 alice',
      'stop 3 alice',
    ])

    // Nothing is stopped twice.
    coordinator.syncPullRequestUpdaters([])
    assert.strictEqual(events.length, 6)
  })

  it('sync keeps an unchanged updater running', t => {
    const { coordinator, updaters, events } = createCoordinator(t)
    coordinator.syncPullRequestUpdaters([{ repository: a, account: alice }])

    coordinator.syncPullRequestUpdaters([{ repository: a, account: alice }])
    // Another instance of the same repository, and the same account with a
    // refreshed token, change nothing either.
    const copy = new Repository(
      a.path,
      a.id,
      a.gitHubRepository,
      false
    ) as RepositoryWithGitHubRepository
    assert.notStrictEqual(copy, a)
    coordinator.syncPullRequestUpdaters([
      { repository: copy, account: account('alice', 'new-token') },
    ])

    assert.strictEqual(updaters.length, 1)
    assert.deepStrictEqual(events, ['start 1 alice'])
  })

  it('sync restarts an updater whose account changed', t => {
    const { coordinator, updaters, events, running } = createCoordinator(t)
    coordinator.syncPullRequestUpdaters([
      { repository: a, account: alice },
      { repository: b, account: alice },
    ])

    coordinator.syncPullRequestUpdaters([
      { repository: a, account: bob },
      { repository: b, account: alice },
    ])

    assert.deepStrictEqual(events, [
      'start 1 alice',
      'start 2 alice',
      'stop 1 alice',
      'start 1 bob',
    ])
    assert.deepStrictEqual(running(), ['2 alice', '1 bob'])
    assert.strictEqual(updaters[2].account, bob)

    // An account on another endpoint with the same login is another account.
    const enterprise = new Account(
      'bob',
      'https://ghe.example.com/api/v3',
      'enterprise',
      'token',
      [],
      '',
      2,
      ''
    )
    coordinator.syncPullRequestUpdaters([
      { repository: a, account: enterprise },
      { repository: b, account: alice },
    ])
    assert.deepStrictEqual(events.slice(4), ['stop 1 bob', 'start 1 bob'])
    assert.strictEqual(updaters[3].account, enterprise)
  })

  it('sync restarts an updater whose repository changed', t => {
    const { coordinator, updaters, events } = createCoordinator(t)
    coordinator.syncPullRequestUpdaters([{ repository: a, account: alice }])

    const renamed = repository(1, 'renamed')
    assert.notStrictEqual(renamed.hash, a.hash)
    coordinator.syncPullRequestUpdaters([
      { repository: renamed, account: alice },
    ])

    assert.deepStrictEqual(events, [
      'start 1 alice',
      'stop 1 alice',
      'start 1 alice',
    ])
    assert.strictEqual(updaters[1].repository, renamed)
  })

  it('startPullRequestUpdater and stopPullRequestUpdater keep their single-updater behavior', t => {
    const { coordinator, events, running } = createCoordinator(t)

    coordinator.startPullRequestUpdater(a, alice)
    assert.deepStrictEqual(running(), ['1 alice'])

    // Starting another one stops the first: there is only one.
    coordinator.startPullRequestUpdater(b, alice)
    assert.deepStrictEqual(running(), ['2 alice'])

    coordinator.syncPullRequestUpdaters([
      { repository: a, account: alice },
      { repository: b, account: alice },
    ])
    coordinator.startPullRequestUpdater(c, bob)
    assert.deepStrictEqual(running(), ['3 bob'])

    coordinator.stopPullRequestUpdater()
    assert.deepStrictEqual(running(), [])
    const count = events.length
    coordinator.stopPullRequestUpdater()
    assert.strictEqual(events.length, count, 'stopping again does nothing')
  })

  it('creates real updaters by default', t => {
    const repositoriesStore = createTestRepositoriesStore()
    t.mock.method(repositoriesStore, 'getAll', async () => [])
    const coordinator = new PullRequestCoordinator(
      createTestPullRequestStore(repositoriesStore),
      repositoriesStore
    )
    const timeouts = t.mock.method(window, 'setTimeout', () => 0)
    t.mock.method(window, 'clearTimeout', () => {})

    coordinator.syncPullRequestUpdaters([{ repository: a, account: alice }])
    // A started PullRequestUpdater schedules its first tick.
    assert.strictEqual(timeouts.mock.callCount(), 1)
    coordinator.syncPullRequestUpdaters([])
  })
})
