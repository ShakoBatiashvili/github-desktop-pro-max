import assert from 'node:assert'
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test'
import { Account } from '../../../src/models/account'
import { getKeyForAccount, getKeyForEndpoint } from '../../../src/lib/auth'
import { ChunkedSecureStore } from '../../../src/lib/stores/chunked-secure-store'
import type { ISecureStore } from '../../../src/lib/stores/stores'

// GitHub Desktop Pro Max shares a Mac with GitHub Desktop (and may share it
// with Desktop Plus), so every keychain service name and secure-store pointer
// it uses must be its own: a sign-out, a failed SSH authentication or a
// secure-store cleanup here must never read, overwrite or delete an item
// belonging to the other apps. The old identities are spelled out here (and
// only in this allowlisted directory) so the tests can prove they are gone.
const originalApp = 'GitHub Desktop'
const oldPlusApp = 'GitHub Desktop Plus'
const oldPlusPointerPrefix = 'desktop-plus-chunked:'

const endpoint = 'https://api.github.com'
const login = 'alice'

interface IKeychainCall {
  readonly operation: 'get' | 'set' | 'delete'
  readonly service: string
  readonly account: string
}

const keychainCalls = new Array<IKeychainCall>()
const tokenStoreMocks = new Array<{ mock: { restore(): void } }>()
let dev: boolean
let TokenStore: typeof import('../../../src/lib/stores/token-store').TokenStore

before(async () => {
  // Backstop: even if a code path reached `keytar` without going through the
  // mocked TokenStore below, it would hit this stub instead of the real macOS
  // Keychain.
  const refuse = () => {
    throw new Error('The unit tests must never reach the real keychain')
  }
  mock.module('keytar', {
    namedExports: {
      setPassword: refuse,
      getPassword: refuse,
      deletePassword: refuse,
    },
  })
  // Imported only now, so that it binds the stub rather than the real module.
  TokenStore = (await import('../../../src/lib/stores/token-store')).TokenStore
})

beforeEach(() => {
  dev = __DEV__
  keychainCalls.length = 0
  tokenStoreMocks.push(
    mock.method(
      TokenStore,
      'setItem',
      async (service: string, account: string) => {
        keychainCalls.push({ operation: 'set', service, account })
      }
    ),
    mock.method(
      TokenStore,
      'getItem',
      async (service: string, account: string) => {
        keychainCalls.push({ operation: 'get', service, account })
        return null
      }
    ),
    mock.method(
      TokenStore,
      'deleteItem',
      async (service: string, account: string) => {
        keychainCalls.push({ operation: 'delete', service, account })
        return true
      }
    )
  )
})

afterEach(() => {
  Object.assign(globalThis, { __DEV__: dev })
  // Restore only these mocks: `mock.restoreAll()` would also undo the
  // `electron` module mock installed by app/test/globals.mts.
  for (const tokenStoreMock of tokenStoreMocks.splice(0)) {
    tokenStoreMock.mock.restore()
  }
})

const setDev = (value: boolean) => Object.assign(globalThis, { __DEV__: value })

describe('account keychain service name', () => {
  it('uses the Pro Max prefix', () => {
    assert.strictEqual(
      getKeyForEndpoint(endpoint, login),
      `GitHub Desktop Pro Max - ${endpoint} - ${login}`
    )
  })

  it('uses the Pro Max Dev prefix in development builds', () => {
    setDev(true)
    assert.strictEqual(
      getKeyForEndpoint(endpoint, login),
      `GitHub Desktop Pro Max Dev - ${endpoint} - ${login}`
    )
  })

  it('derives the key for an account from its endpoint and login', () => {
    const account = new Account(
      login,
      endpoint,
      'dotcom',
      'token',
      [],
      '',
      1,
      ''
    )
    assert.strictEqual(
      getKeyForAccount(account),
      `GitHub Desktop Pro Max - ${endpoint} - ${login}`
    )
  })

  for (const development of [false, true]) {
    it(`never matches GitHub Desktop's or Desktop Plus's service names (dev: ${development})`, () => {
      setDev(development)
      const key = getKeyForEndpoint(endpoint, login)
      const oldKeys = [
        `${originalApp} - ${endpoint}`,
        `${originalApp} - ${endpoint} - ${login}`,
        `${originalApp} Dev - ${endpoint}`,
        `${originalApp} Dev - ${endpoint} - ${login}`,
        `${oldPlusApp} - ${endpoint} - ${login}`,
        `${oldPlusApp} Dev - ${endpoint} - ${login}`,
      ]
      assert.ok(!oldKeys.includes(key), key)
    })
  }
})

describe('generic git credentials', () => {
  it('stores, reads and deletes them under the Pro Max service name', async () => {
    const generic = await import('../../../src/lib/generic-git-auth')
    const host = 'https://git.example.com'
    const service = `GitHub Desktop Pro Max - ${host} - bob`

    await generic.setGenericPassword(host, 'bob', 'secret')
    await generic.getGenericPassword(host, 'bob')
    await generic.deleteGenericCredential(host, 'bob')

    assert.deepStrictEqual(keychainCalls, [
      { operation: 'set', service, account: 'bob' },
      { operation: 'get', service, account: 'bob' },
      { operation: 'delete', service, account: 'bob' },
    ])
  })
})

describe('Copilot BYOK keychain service name', () => {
  it('uses the Pro Max prefix', async () => {
    const byok = await import('../../../src/lib/copilot/byok')
    const service = 'GitHub Desktop Pro Max - Copilot BYOK provider'

    await byok.setBYOKSecret('provider-1', 'secret')
    await byok.getBYOKSecret('provider-1')
    await byok.deleteBYOKSecret('provider-1')

    assert.deepStrictEqual(keychainCalls, [
      { operation: 'set', service, account: 'provider-1' },
      { operation: 'get', service, account: 'provider-1' },
      { operation: 'delete', service, account: 'provider-1' },
    ])
  })

  it('uses the Pro Max Dev prefix in development builds', async () => {
    const byok = await import('../../../src/lib/copilot/byok')
    setDev(true)

    await byok.setBYOKSecret('provider-1', 'secret')

    assert.deepStrictEqual(keychainCalls, [
      {
        operation: 'set',
        service: 'GitHub Desktop Pro Max Dev - Copilot BYOK provider',
        account: 'provider-1',
      },
    ])
  })
})

describe('SSH credential keychain service names', () => {
  it('uses the Pro Max prefix', async () => {
    const { getSSHCredentialStoreKey } = await import(
      '../../../src/lib/ssh/ssh-credential-storage'
    )
    assert.strictEqual(
      getSSHCredentialStoreKey('SSH user password'),
      'GitHub Desktop Pro Max - SSH user password'
    )
  })

  it('uses the Pro Max Dev prefix in development builds', async () => {
    const { getSSHCredentialStoreKey } = await import(
      '../../../src/lib/ssh/ssh-credential-storage'
    )
    setDev(true)
    assert.strictEqual(
      getSSHCredentialStoreKey('SSH key passphrases'),
      'GitHub Desktop Pro Max Dev - SSH key passphrases'
    )
  })

  it('never matches the service names GitHub Desktop uses for SSH secrets', async () => {
    const { getSSHCredentialStoreKey } = await import(
      '../../../src/lib/ssh/ssh-credential-storage'
    )
    for (const development of [false, true]) {
      setDev(development)
      for (const name of ['SSH key passphrases', 'SSH user password']) {
        const key = getSSHCredentialStoreKey(name)
        assert.notStrictEqual(key, `${originalApp} - ${name}`)
        assert.notStrictEqual(key, `${originalApp} Dev - ${name}`)
        assert.notStrictEqual(key, `${oldPlusApp} - ${name}`)
        assert.notStrictEqual(key, `${oldPlusApp} Dev - ${name}`)
      }
    }
  })

  it('stores, reads and deletes a user password under the Pro Max service name', async () => {
    const sshPassword = await import('../../../src/lib/ssh/ssh-user-password')
    const storage = await import('../../../src/lib/ssh/ssh-credential-storage')
    const service = 'GitHub Desktop Pro Max - SSH user password'

    await sshPassword.setSSHUserPassword('operation', 'me@host', 'secret')
    await sshPassword.getSSHUserPassword('me@host')
    // A failed authentication deletes what it just stored, and nothing else.
    await storage.deleteMostRecentSSHCredential('operation')

    assert.deepStrictEqual(keychainCalls, [
      { operation: 'set', service, account: 'me@host' },
      { operation: 'get', service, account: 'me@host' },
      { operation: 'delete', service, account: 'me@host' },
    ])
  })
})

/** An in-memory secure store that records every item it is asked to touch. */
class RecordingSecureStore implements ISecureStore {
  public readonly items = new Map<string, string>()
  public readonly reads = new Array<string>()
  public readonly writes = new Array<string>()
  public readonly deletes = new Array<string>()

  public async getItem(key: string, account: string) {
    this.reads.push(account)
    return this.items.get(`${key}\u0000${account}`) ?? null
  }

  public async setItem(key: string, account: string, value: string) {
    this.writes.push(account)
    this.items.set(`${key}\u0000${account}`, value)
  }

  public async deleteItem(key: string, account: string) {
    this.deletes.push(account)
    return this.items.delete(`${key}\u0000${account}`)
  }

  public peek(key: string, account: string) {
    return this.items.get(`${key}\u0000${account}`)
  }

  public clearHistory() {
    this.reads.length = 0
    this.writes.length = 0
    this.deletes.length = 0
  }
}

describe('chunked secure store pointer prefix', () => {
  const key = `GitHub Desktop Pro Max - ${endpoint} - ${login}`
  const largeValue = 'x'.repeat(5000)
  const generationPattern = '[0-9a-f-]{36}'
  let inner: RecordingSecureStore
  let store: ChunkedSecureStore

  beforeEach(() => {
    inner = new RecordingSecureStore()
    store = new ChunkedSecureStore(inner)
  })

  it('keeps small values as they are', async () => {
    await store.setItem(key, login, 'small-token')
    assert.strictEqual(inner.peek(key, login), 'small-token')
    assert.strictEqual(await store.getItem(key, login), 'small-token')
  })

  it('points at oversized values with the promax-chunked prefix and reads them back', async () => {
    await store.setItem(key, login, largeValue)

    const pointer = inner.peek(key, login)
    assert.ok(pointer !== undefined)
    assert.match(
      pointer,
      new RegExp(`^promax-chunked:1:${generationPattern}:3:5000$`)
    )
    assert.ok(!pointer.startsWith(oldPlusPointerPrefix))
    assert.strictEqual(await store.getItem(key, login), largeValue)
  })

  it('chunks a value that itself looks like a promax-chunked pointer', async () => {
    const lookalike = 'promax-chunked:1:abc:1:1'
    await store.setItem(key, login, lookalike)
    assert.notStrictEqual(inner.peek(key, login), lookalike)
    assert.strictEqual(await store.getItem(key, login), lookalike)
  })

  it('deletes the chunks along with the main item', async () => {
    await store.setItem(key, login, largeValue)
    assert.strictEqual(await store.deleteItem(key, login), true)
    assert.strictEqual(inner.items.size, 0)
  })

  it('deletes the chunks when a small value replaces a chunked one', async () => {
    await store.setItem(key, login, largeValue)
    await store.setItem(key, login, 'small-token')
    assert.deepStrictEqual([...inner.items.values()], ['small-token'])
  })

  it('rejects a malformed promax-chunked pointer without echoing it', async () => {
    const malformed = 'promax-chunked:1:not-hex!:2:10'
    inner.items.set(`${key}\u0000${login}`, malformed)
    await assert.rejects(store.getItem(key, login), (e: Error) => {
      assert.ok(!e.message.includes(malformed))
      return true
    })
  })

  describe('with a pointer written under the old Desktop Plus prefix', () => {
    const generation = '0b3f6a52-7c1d-4e0a-9a54-3d2f5e1c8b77'
    const oldPointer = `${oldPlusPointerPrefix}1:${generation}:2:10`
    const chunkLogin = (i: number) => `${login}:chunk:${generation}:${i}`

    beforeEach(() => {
      inner.items.set(`${key}\u0000${login}`, oldPointer)
      inner.items.set(`${key}\u0000${chunkLogin(0)}`, 'hello')
      inner.items.set(`${key}\u0000${chunkLogin(1)}`, 'world')
      inner.clearHistory()
    })

    it('treats it as an ordinary value and never reads its chunks', async () => {
      assert.strictEqual(await store.getItem(key, login), oldPointer)
      assert.deepStrictEqual(inner.reads, [login])
    })

    it('leaves its chunks alone when the item is deleted', async () => {
      await store.deleteItem(key, login)
      assert.deepStrictEqual(inner.deletes, [login])
      assert.strictEqual(inner.peek(key, chunkLogin(0)), 'hello')
      assert.strictEqual(inner.peek(key, chunkLogin(1)), 'world')
    })

    it('leaves its chunks alone when the item is replaced', async () => {
      await store.setItem(key, login, 'small-token')
      assert.deepStrictEqual(inner.deletes, [])
      assert.strictEqual(inner.peek(key, chunkLogin(0)), 'hello')
      assert.strictEqual(inner.peek(key, chunkLogin(1)), 'world')

      await store.setItem(key, login, largeValue)
      assert.deepStrictEqual(inner.deletes, [])
      assert.strictEqual(inner.peek(key, chunkLogin(0)), 'hello')
      assert.strictEqual(inner.peek(key, chunkLogin(1)), 'world')
    })

    it('stores a plain value that starts with the old prefix verbatim', async () => {
      await store.setItem(key, login, oldPointer)
      assert.strictEqual(inner.peek(key, login), oldPointer)
      assert.strictEqual(inner.writes.length, 1)
    })
  })
})
