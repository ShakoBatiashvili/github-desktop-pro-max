import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../../src/models/account'
import { AccountsStore } from '../../src/lib/stores/accounts-store'
import {
  AccountRequiresSignInError,
  CredentialSessions,
} from '../../src/lib/credential-sessions'
import { IOAuthToken } from '../../src/lib/oauth-token'
import {
  deserializeAccountCredential,
  serializeAccountCredential,
} from '../../src/lib/account-credential'
import { getKeyForAccount } from '../../src/lib/auth'
import { ForkAccountMigrationKey } from '../../src/lib/stores/helpers/migrate-fork-account-assignments'
import { InMemoryStore, AsyncInMemoryStore } from '../helpers/stores'

// Every token below is fake.
const now = 1_800_000_000_000
const account = new Account(
  'octocat',
  'https://api.github.com',
  'dotcom',
  'fake-octocat-access',
  [],
  '',
  1,
  'Octocat'
)
const other = new Account(
  'hubot',
  account.endpoint,
  'dotcom',
  'fake-hubot-access',
  [],
  '',
  2,
  'Hubot'
)
const third = new Account(
  'monalisa',
  account.endpoint,
  'dotcom',
  'fake-monalisa-access',
  [],
  '',
  3,
  'Mona'
)
const renewed: IOAuthToken = {
  accessToken: 'fake-renewed-access',
  refreshToken: 'fake-renewed-refresh',
  expiresAt: now + 28_800_000,
  refreshTokenExpiresAt: now + 200_000_000,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(r => {
    resolve = r
  })
  return { promise, resolve }
}

/**
 * The two-window setup of account-token-lifecycle-test.ts: `setup()` makes the
 * first window, and `window(data, secure)` another one, each with its own
 * AccountsStore over the same `users` entry and the same secure storage.
 */
function setup() {
  const data = new InMemoryStore()
  const secure = new AsyncInMemoryStore()
  const store = new AccountsStore(
    data,
    secure,
    async () => renewed,
    () => now,
    async () => true
  )
  return { store, data, secure }
}

const window = (data: InMemoryStore, secure: AsyncInMemoryStore) =>
  new AccountsStore(
    data,
    secure,
    async () => renewed,
    () => now,
    async () => true
  )

const persistedLogins = (data: InMemoryStore): ReadonlyArray<string> =>
  JSON.parse(data.getItem('users') ?? '[]').map(
    (user: { login: string }) => user.login
  )

const persistedUsers = (data: InMemoryStore): Array<Record<string, unknown>> =>
  JSON.parse(data.getItem('users') ?? '[]')

const storedValue = (secure: AsyncInMemoryStore, a: Account) =>
  secure.getItem(getKeyForAccount(a), a.login)

/** Resolves once every pending promise callback has run. */
const settle = () => new Promise<void>(resolve => setImmediate(resolve))

describe('AccountsStore across app windows', () => {
  it('preserves a newer sign-in when another window removes an older session', async () => {
    const { data, secure } = setup()
    const revoked = new Array<string>()
    const first = new AccountsStore(
      data,
      secure,
      async () => renewed,
      () => now,
      async credential => {
        revoked.push(credential.token)
        return true
      }
    )
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    const replacement = account.withToken('fake-new-sign-in')
    await second.addAccount(replacement)

    const removed = await first.removeAccount(account)

    assert.equal(removed?.token, account.token)
    assert.deepEqual(revoked, [])
    assert.deepEqual(persistedLogins(data), [account.login])
    assert.equal(
      deserializeAccountCredential(await storedValue(secure, account))
        ?.accessToken,
      replacement.token
    )
    assert.deepEqual(await window(data, secure).getAll(), [replacement])
  })

  it('does not revoke a token reused by a newer sign-in during automatic invalidation', async () => {
    const { data, secure } = setup()
    const revoked = new Array<string>()
    const first = new AccountsStore(
      data,
      secure,
      async () => renewed,
      () => now,
      async credential => {
        revoked.push(credential.token)
        return true
      }
    )
    await first.addAccount(account)
    const second = window(data, secure)
    await second.addAccount(account)

    await first.invalidateToken(account.endpoint, account.token)

    assert.deepEqual(revoked, [])
    assert.deepEqual(await window(data, secure).getAll(), [account])
  })

  for (const reuseToken of [false, true]) {
    it(`does not publish an older renewal over a newer sign-in (token reused: ${reuseToken})`, async () => {
      const { store: first, data, secure } = setup()
      await first.addAccount(account, {
        ...renewed,
        accessToken: account.token,
        expiresAt: now,
      })
      const exchanging = deferred<void>()
      const exchange = deferred<IOAuthToken>()
      const revoked = new Array<string>()
      const second = new AccountsStore(
        data,
        secure,
        () => {
          exchanging.resolve()
          return exchange.promise
        },
        () => now,
        async credential => {
          revoked.push(credential.token)
          return true
        }
      )
      const [loaded] = await second.getAll()
      const renewal = second.getAccountWithFreshToken(loaded)
      const rejected = assert.rejects(
        renewal,
        /sign in again|save renewed credentials/i
      )
      await exchanging.promise
      const replacement = account.withToken(
        reuseToken ? renewed.accessToken : 'fake-replacement-sign-in'
      )
      await first.addAccount(replacement)
      exchange.resolve(renewed)

      await rejected
      assert.deepEqual(revoked, reuseToken ? [] : [renewed.accessToken])
      assert.equal(
        deserializeAccountCredential(await storedValue(secure, account))
          ?.accessToken,
        replacement.token
      )
      assert.deepEqual(await window(data, secure).getAll(), [replacement])
    })
  }

  it('adopts an account another window signed in', async () => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    assert.deepEqual(await second.getAll(), [account])

    await first.addAccount(other)
    await second.reloadFromStorage()

    const accounts = await second.getAll()
    assert.deepEqual(accounts, [account, other])
    assert.equal(accounts[1].token, other.token)
    assert.equal(
      (await second.getAccountWithFreshToken(other)).token,
      other.token
    )
    assert.equal(
      await second.resolveToken(other.endpoint, other.token),
      other.token
    )
  })

  it('forgets an account another window removed', async () => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    assert.deepEqual(await second.getAll(), [account])

    await first.removeAccount(account)
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [])
    await assert.rejects(
      second.getAccountWithFreshToken(account),
      AccountRequiresSignInError
    )
  })

  it('reloading writes nothing', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    assert.deepEqual(await second.getAll(), [account])
    // One account to adopt, one to forget, and one signed out by its window.
    await first.addAccount(other)
    await first.removeAccount(account)
    await first.addAccount(third)
    const signedOut = serializeAccountCredential(null)
    await secure.setItem(getKeyForAccount(third), third.login, signedOut)

    const dataSetItem = t.mock.method(data, 'setItem')
    const secureSetItem = t.mock.method(secure, 'setItem')
    const secureDeleteItem = t.mock.method(secure, 'deleteItem')
    await second.reloadFromStorage()

    assert.equal(dataSetItem.mock.callCount(), 0)
    assert.equal(secureSetItem.mock.callCount(), 0)
    assert.equal(secureDeleteItem.mock.callCount(), 0)
    assert.deepEqual(await second.getAll(), [other])
    assert.equal(await storedValue(secure, third), signedOut)
  })

  it('emits only when the accounts changed', async () => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    let updates = 0
    second.onDidUpdate(() => updates++)

    await first.addAccount(other)
    await second.reloadFromStorage()
    assert.equal(updates, 1)

    await second.reloadFromStorage()
    assert.equal(updates, 1)
  })

  it('skips an account whose credential cannot be read yet', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    await first.addAccount(other)

    const getItem = secure.getItem.bind(secure)
    const locked = t.mock.method(
      secure,
      'getItem',
      (key: string, login?: string) =>
        login === other.login ? Promise.resolve(null) : getItem(key, login)
    )
    const secureSetItem = t.mock.method(secure, 'setItem')
    const secureDeleteItem = t.mock.method(secure, 'deleteItem')
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [account])
    assert.equal(secureSetItem.mock.callCount(), 0)
    assert.equal(secureDeleteItem.mock.callCount(), 0)

    locked.mock.restore()
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [account, other])
    assert.equal(
      (await second.getAccountWithFreshToken(other)).token,
      other.token
    )
  })

  it('a reload started during another reload runs after it', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    await first.addAccount(other)

    // Hold the first reload while it reads the new account's credential.
    const getItem = secure.getItem.bind(secure)
    const reading = deferred<void>()
    const gate = deferred<void>()
    let reads = 0
    t.mock.method(secure, 'getItem', async (key: string, login?: string) => {
      if (login !== other.login) {
        return getItem(key, login)
      }
      const read = ++reads
      const value = await getItem(key, login)
      if (read === 1) {
        reading.resolve()
        await gate.promise
      }
      return value
    })

    const finished = new Array<string>()
    const firstReload = second
      .reloadFromStorage()
      .then(() => finished.push('first'))
    const secondReload = second
      .reloadFromStorage()
      .then(() => finished.push('second'))
    try {
      await reading.promise
      await settle()
      assert.deepEqual(finished, [])
    } finally {
      gate.resolve()
    }
    await Promise.all([firstReload, secondReload])

    assert.deepEqual(finished, ['first', 'second'])
    const accounts = await second.getAll()
    assert.equal(accounts.filter(a => a.login === other.login).length, 1)
    assert.deepEqual(accounts, [account, other])
    // The second reload found the account loaded and did not read it again.
    assert.equal(reads, 1)
  })

  it('an adopted account removed in this window disappears from the other', async () => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    await first.addAccount(other)
    await second.reloadFromStorage()
    assert.deepEqual(await second.getAll(), [account, other])

    const removed = await second.removeAccount(other)
    assert.equal(removed?.token, other.token)
    await first.reloadFromStorage()

    assert.deepEqual(await first.getAll(), [account])
    assert.deepEqual(await second.getAll(), [account])
    assert.deepEqual(persistedLogins(data), [account.login])
    assert.equal(await storedValue(secure, other), null)
  })

  it('keeps a sign-in another window makes again of an account a reload forgot', async () => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    await first.addAccount(other)
    const second = window(data, secure)
    assert.deepEqual(await second.getAll(), [account, other])
    await first.removeAccount(other)
    await second.reloadFromStorage()
    assert.deepEqual(await second.getAll(), [account])

    // The other window signs it in again, and this window saves before it
    // hears of that.
    await first.addAccount(other)
    await second.addAccount(third)

    assert.deepEqual(persistedLogins(data), [
      account.login,
      third.login,
      other.login,
    ])
    await second.reloadFromStorage()
    assert.deepEqual(await second.getAll(), [account, third, other])
  })

  it('saving notifies onDidPersist and reloading does not', async () => {
    const { store: first, data, secure } = setup()
    let persisted = 0
    first.onDidPersist(() => persisted++)

    await first.addAccount(account)
    assert.equal(persisted, 1)

    const second = window(data, secure)
    await second.getAll()
    await second.addAccount(other)
    await first.reloadFromStorage()

    assert.deepEqual(await first.getAll(), [account, other])
    assert.equal(persisted, 1)
  })

  it('keeps the live session of an account this window already loaded', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    const [loaded] = await second.getAll()
    const getToken = second.createTokenGetter(loaded)
    await first.addAccount(other)

    const restore = t.mock.method(CredentialSessions.prototype, 'restore')
    await second.reloadFromStorage()
    await second.reloadFromStorage()

    assert.deepEqual(
      restore.mock.calls.map(call => call.arguments[0].login),
      [other.login]
    )
    const [kept] = await second.getAll()
    assert.equal(kept, loaded)
    assert.equal((await getToken()).accessToken, account.token)
  })

  it('leaves entries that loading would migrate for the next launch', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()

    const oldGHE = new Account(
      'ghe-user',
      'https://example.ghe.com/api/v3',
      'enterprise',
      'fake-ghe-access',
      [],
      '',
      4,
      'GHE'
    )
    const invalid = new Account(
      'invalid',
      'not a url',
      'enterprise',
      'fake-invalid-access',
      [],
      '',
      5,
      'Invalid'
    )
    for (const a of [other, third, oldGHE, invalid]) {
      await secure.setItem(getKeyForAccount(a), a.login, a.token)
    }
    const withoutApiType: Record<string, unknown> = { ...third.withToken('') }
    delete withoutApiType.apiType
    data.setItem(
      'users',
      JSON.stringify([
        ...persistedUsers(data),
        { ...other.withToken(''), refreshToken: 'fake-legacy-refresh' },
        withoutApiType,
        oldGHE.withToken(''),
        invalid.withToken(''),
      ])
    )

    const dataSetItem = t.mock.method(data, 'setItem')
    const secureSetItem = t.mock.method(secure, 'setItem')
    const secureDeleteItem = t.mock.method(secure, 'deleteItem')
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [account])
    assert.equal(dataSetItem.mock.callCount(), 0)
    assert.equal(secureSetItem.mock.callCount(), 0)
    assert.equal(secureDeleteItem.mock.callCount(), 0)
  })

  it('never deletes, reports or logs a credential it cannot read or use', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    await first.addAccount(other)
    await first.addAccount(third)
    const signedOut = serializeAccountCredential(null)
    await secure.setItem(getKeyForAccount(third), third.login, signedOut)

    const getItem = secure.getItem.bind(secure)
    t.mock.method(secure, 'getItem', (key: string, login?: string) =>
      login === other.login
        ? Promise.reject(new Error('Keychain locked'))
        : getItem(key, login)
    )
    const secureDeleteItem = t.mock.method(secure, 'deleteItem')
    const errors = new Array<Error>()
    second.onDidError(error => errors.push(error))
    const logged = [
      t.mock.method(log, 'error'),
      t.mock.method(log, 'warn'),
      t.mock.method(log, 'info'),
    ]
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [account])
    assert.equal(secureDeleteItem.mock.callCount(), 0)
    assert.deepEqual(errors, [])
    assert.equal(await storedValue(secure, third), signedOut)
    for (const method of logged) {
      for (const call of method.mock.calls) {
        assert.ok(
          !call.arguments.some(arg => String(arg).includes('fake-')),
          'a log call carries a credential'
        )
      }
    }
  })

  it('does not adopt an account removed while its credential is read', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    await first.addAccount(other)

    // The reload reads the credential before the other window removes it.
    const getItem = secure.getItem.bind(secure)
    const reading = deferred<void>()
    const gate = deferred<void>()
    let held = false
    t.mock.method(secure, 'getItem', async (key: string, login?: string) => {
      const value = await getItem(key, login)
      if (login === other.login && !held) {
        held = true
        reading.resolve()
        await gate.promise
      }
      return value
    })

    const reload = second.reloadFromStorage()
    try {
      await reading.promise
      await first.removeAccount(other)
    } finally {
      gate.resolve()
    }
    await reload

    assert.deepEqual(await second.getAll(), [account])
    assert.deepEqual(persistedLogins(data), [account.login])
    await assert.rejects(
      second.getAccountWithFreshToken(other),
      AccountRequiresSignInError
    )
  })

  for (const finishesFirst of ['the sign-in', 'the reload'] as const) {
    it(`keeps a sign-in this window makes during a reload (${finishesFirst} finishes first)`, async t => {
      const { store: first, data, secure } = setup()
      await first.addAccount(account)
      const second = window(data, secure)
      await second.getAll()
      await first.addAccount(other)
      const signedIn = other.withToken('fake-second-window-access')

      const reading = deferred<void>()
      const gate = deferred<void>()
      if (finishesFirst === 'the sign-in') {
        // Hold the reload's read of the other window's credential.
        const getItem = secure.getItem.bind(secure)
        let held = false
        t.mock.method(
          secure,
          'getItem',
          async (key: string, login?: string) => {
            const value = await getItem(key, login)
            if (login === other.login && !held) {
              held = true
              reading.resolve()
              await gate.promise
            }
            return value
          }
        )
      } else {
        // Hold this window's sign-in while it saves its credential.
        const setItem = secure.setItem.bind(secure)
        t.mock.method(
          secure,
          'setItem',
          async (key: string, login: string, value: string) => {
            if (login === other.login) {
              reading.resolve()
              await gate.promise
            }
            return setItem(key, login, value)
          }
        )
      }

      let held: Promise<unknown>
      let signIn: Promise<Account | null>
      if (finishesFirst === 'the sign-in') {
        held = second.reloadFromStorage()
        try {
          await reading.promise
          signIn = second.addAccount(signedIn)
          await signIn
        } finally {
          gate.resolve()
        }
      } else {
        signIn = second.addAccount(signedIn)
        held = signIn
        try {
          await reading.promise
          await second.reloadFromStorage()
        } finally {
          gate.resolve()
        }
      }
      await held

      assert.deepEqual(await signIn, signedIn)
      const accounts = await second.getAll()
      assert.deepEqual(accounts, [account, signedIn])
      assert.equal(
        (await second.getAccountWithFreshToken(other)).token,
        signedIn.token
      )
      assert.equal(
        deserializeAccountCredential(await storedValue(secure, other))
          ?.accessToken,
        signedIn.token
      )
    })
  }

  it('a reload after a failed load does nothing and resolves', async () => {
    const data = new InMemoryStore()
    const secure = new AsyncInMemoryStore()
    // `users` that cannot be parsed, holding the text of a (fake) legacy
    // refresh token, which the parse error may quote.
    const users = '[{"login":"octocat","refreshToken": fake-legacy-refresh}]'
    data.setItem('users', users)
    // As after the first launch: the fork migration no longer parses `users`.
    const migrated = localStorage.getItem(ForkAccountMigrationKey)
    localStorage.setItem(ForkAccountMigrationKey, '1')
    let store: AccountsStore
    try {
      store = window(data, secure)
    } finally {
      if (migrated === null) {
        localStorage.removeItem(ForkAccountMigrationKey)
      } else {
        localStorage.setItem(ForkAccountMigrationKey, migrated)
      }
    }
    await assert.rejects(store.getAll())

    // Not printed: the load's error may quote `users`.
    let rejected = false
    await store.reloadFromStorage().catch(() => {
      rejected = true
    })
    assert.equal(rejected, false, 'the reload passed on the failed load')
    assert.equal(data.getItem('users'), users)
  })

  it('a reload whose update listener throws does not block later reloads', async () => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)
    const second = window(data, secure)
    await second.getAll()
    let thrown = false
    second.onDidUpdate(() => {
      if (!thrown) {
        thrown = true
        throw new Error('listener failed')
      }
    })

    await first.addAccount(other)
    await assert.rejects(second.reloadFromStorage(), /listener failed/)
    await first.addAccount(third)
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [account, other, third])
  })

  it('a reload started before loading finished waits for it', async t => {
    const { store: first, data, secure } = setup()
    await first.addAccount(account)

    // Hold the second window's load while it reads the credential.
    const getItem = secure.getItem.bind(secure)
    const reading = deferred<void>()
    const gate = deferred<void>()
    let held = false
    t.mock.method(secure, 'getItem', async (key: string, login?: string) => {
      const value = await getItem(key, login)
      if (login === account.login && !held) {
        held = true
        reading.resolve()
        await gate.promise
      }
      return value
    })
    const restore = t.mock.method(CredentialSessions.prototype, 'restore')
    const second = window(data, secure)
    let reload: Promise<void> | undefined
    try {
      await reading.promise
      reload = second.reloadFromStorage()
      await settle()
    } finally {
      gate.resolve()
    }
    await reload

    const accounts = await second.getAll()
    assert.deepEqual(accounts, [account])
    assert.deepEqual(
      restore.mock.calls.map(call => call.arguments[0].login),
      [account.login]
    )
    assert.equal(
      (await second.createTokenGetter(accounts[0])()).accessToken,
      account.token
    )
  })

  it('adopting and forgetting log no credential', async t => {
    const { store: first, data, secure } = setup()
    const otherRefreshToken = 'fake-hubot-refresh'
    await first.addAccount(account)
    await first.addAccount(third)
    const second = window(data, secure)
    await second.getAll()
    // One account to adopt, with a refresh token, and one to forget.
    await first.addAccount(other, {
      accessToken: other.token,
      refreshToken: otherRefreshToken,
      expiresAt: now + 28_800_000,
    })
    await first.removeAccount(third)

    const spies = {
      error: t.mock.method(log, 'error'),
      warn: t.mock.method(log, 'warn'),
      info: t.mock.method(log, 'info'),
      debug: t.mock.method(log, 'debug'),
    }
    await second.reloadFromStorage()

    assert.deepEqual(await second.getAll(), [account, other])
    const calls = Object.entries(spies).flatMap(([level, spy]) =>
      spy.mock.calls.map(call => [level, ...call.arguments])
    )
    for (const secret of [
      account.token,
      other.token,
      otherRefreshToken,
      third.token,
    ]) {
      assert.ok(
        !calls.some(call => call.some(arg => String(arg).includes(secret))),
        'a log call carries a credential'
      )
    }
    // Nothing but the login-level message of the forget.
    assert.deepEqual(calls, [
      ['info', `Account '${third.login}' was removed in another window.`],
    ])
  })
})
