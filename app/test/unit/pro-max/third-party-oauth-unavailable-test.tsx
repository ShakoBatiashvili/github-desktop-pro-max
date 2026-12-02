import assert from 'node:assert'
import { describe, it, TestContext } from 'node:test'
import * as React from 'react'
import { ipcRenderer } from 'electron'
import {
  BitbucketCloudAPIEndpoint,
  CodebergCloudAPIEndpoint,
  getThirdPartyOAuthApp,
  GiteaCloudAPIEndpoint,
  GitLabCloudAPIEndpoint,
  isThirdPartyOAuthAvailable,
} from '../../../src/lib/api'
import { shell } from '../../../src/lib/app-shell'
import { RegisteredApiType } from '../../../src/lib/endpoint-api-type-registry'
import { ISerializableMenuItem } from '../../../src/lib/menu-item'
import {
  getOAuthUnavailableMessage,
  SignInResult,
  SignInStep,
  SignInStore,
} from '../../../src/lib/stores/sign-in-store'
import { AccountsStore } from '../../../src/lib/stores'
import { Account } from '../../../src/models/account'
import { CloneRepositoryTab } from '../../../src/models/clone-repository-tab'
import { Accounts } from '../../../src/ui/preferences/accounts'
import { CloneRepository } from '../../../src/ui/clone-repository/clone-repository'
import { SignIn } from '../../../src/ui/sign-in/sign-in'
import type { Dispatcher } from '../../../src/ui/dispatcher'
import { setDefaultDir } from '../../../src/ui/lib/default-dir'
import { AsyncInMemoryStore, InMemoryStore } from '../../helpers/stores'
import { createTempDirectory } from '../../helpers/temp'
import { fireEvent, render, screen, waitFor } from '../../helpers/ui/render'

// Pro Max has no OAuth apps registered for Bitbucket, GitLab, Codeberg or
// Gitea, so their OAuth sign-in is unavailable. Personal access token sign-in
// for GitLab, Forgejo and Gitea is a separate flow and keeps working.
const providers = [
  ['bitbucket', 'Bitbucket', BitbucketCloudAPIEndpoint],
  ['gitlab', 'GitLab', GitLabCloudAPIEndpoint],
  ['forgejo', 'Codeberg', CodebergCloudAPIEndpoint],
  ['gitea', 'Gitea', GiteaCloudAPIEndpoint],
] as const

/** Dialogs notify the main process when they open; stub the IPC send. */
function stubIpcSend(t: TestContext) {
  const original = ipcRenderer.send
  ipcRenderer.send = () => {}
  t.after(() => {
    ipcRenderer.send = original
  })
}

function createSignInStore(t: TestContext) {
  const store = new SignInStore(
    new AccountsStore(new InMemoryStore(), new AsyncInMemoryStore())
  )
  t.after(() => store.reset())
  return store
}

function beginCloudSignIn(store: SignInStore, apiType: RegisteredApiType) {
  switch (apiType) {
    case 'bitbucket':
      return store.beginBitbucketSignIn()
    case 'gitlab':
      return store.beginGitLabSignIn()
    case 'forgejo':
      return store.beginCodebergSignIn()
    case 'gitea':
      return store.beginGiteaSignIn()
  }
}

describe('third-party OAuth configuration', () => {
  for (const [apiType] of providers) {
    it(`has no credentials for ${apiType}, so its OAuth sign-in is unavailable`, () => {
      assert.deepStrictEqual(getThirdPartyOAuthApp(apiType), {
        clientId: '',
        clientSecret: '',
      })
      assert.strictEqual(isThirdPartyOAuthAvailable(apiType), false)
    })
  }

  it('only reports an unavailable message for third-party OAuth', () => {
    assert.strictEqual(getOAuthUnavailableMessage('dotcom'), null)
    assert.strictEqual(getOAuthUnavailableMessage('enterprise'), null)
    for (const [apiType, name] of providers) {
      assert.match(
        getOAuthUnavailableMessage(apiType) ?? '',
        new RegExp(`${name}.* isn't available in GitHub Desktop Pro Max`)
      )
    }
  })

  it('points to personal access token sign-in where it exists', () => {
    assert.match(
      getOAuthUnavailableMessage('gitlab') ?? '',
      /Self-hosted GitLab.*personal access token/i
    )
    assert.match(
      getOAuthUnavailableMessage('forgejo') ?? '',
      /Self-hosted Forgejo.*personal access token/i
    )
    assert.match(
      getOAuthUnavailableMessage('gitea') ?? '',
      /Self-hosted Gitea.*personal access token/i
    )
    assert.doesNotMatch(
      getOAuthUnavailableMessage('bitbucket') ?? '',
      /personal access token/
    )
  })
})

describe('sign-in store with third-party OAuth unavailable', () => {
  for (const [apiType] of providers) {
    it(`does not open a browser for ${apiType} and reports why`, async t => {
      const store = createSignInStore(t)
      const openExternal = t.mock.method(
        shell,
        'openExternal',
        async () => true
      )
      const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
        throw new Error('Unexpected request')
      })
      beginCloudSignIn(store, apiType)

      await store.authenticateWithBrowser()

      const state = store.getState()
      assert.ok(state?.kind === SignInStep.Authentication)
      assert.strictEqual(state.apiType, apiType)
      assert.strictEqual(state.loading, false)
      assert.strictEqual(state.oauthState, undefined)
      assert.strictEqual(
        state.error?.message,
        getOAuthUnavailableMessage(apiType)
      )
      assert.strictEqual(openExternal.mock.callCount(), 0)
      assert.strictEqual(fetchMock.mock.callCount(), 0)
    })
  }

  it('still reaches personal access token entry for the cloud hosts', async t => {
    for (const [apiType, endpoint, webBaseUrl] of [
      ['gitlab', GitLabCloudAPIEndpoint, 'https://gitlab.com'],
      ['forgejo', CodebergCloudAPIEndpoint, 'https://codeberg.org'],
      ['gitea', GiteaCloudAPIEndpoint, 'https://gitea.com'],
    ] as const) {
      const store = createSignInStore(t)
      store.beginSelfHostedSignIn(apiType)
      await store.setEndpoint(webBaseUrl)
      const state = store.getState()
      assert.ok(state?.kind === SignInStep.TokenEntry, apiType)
      assert.strictEqual(state.endpoint, endpoint)
      assert.strictEqual(state.error, null)
    }
  })

  it('signs in to GitLab.com with a personal access token', async t => {
    const store = createSignInStore(t)
    const results = new Array<SignInResult>()
    store.beginSelfHostedSignIn('gitlab', result => results.push(result))
    await store.setEndpoint('https://gitlab.com')
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) =>
      String(input).includes('/user/emails')
        ? Response.json([])
        : Response.json({
            id: 42,
            username: 'joan',
            name: 'Joan',
            avatar_url: 'https://gitlab.com/avatar.png',
            web_url: 'https://gitlab.com/joan',
          })
    )

    await store.setToken('test-personal-access-token')

    assert.strictEqual(results.length, 1)
    const [result] = results
    assert.ok(result.kind === 'success')
    assert.strictEqual(result.account.apiType, 'gitlab')
    assert.strictEqual(result.account.endpoint, GitLabCloudAPIEndpoint)
    assert.strictEqual(result.account.token, 'test-personal-access-token')
  })
})

describe('sign-in dialog with third-party OAuth unavailable', () => {
  const noop = () => {}
  const dispatcher = {
    requestBrowserAuthentication: () =>
      assert.fail('Unexpected browser sign-in'),
    resetSignInState: noop,
    closePopup: noop,
  } as unknown as Dispatcher

  function renderDialog(apiType: Account['apiType'], endpoint: string) {
    return render(
      <SignIn
        dispatcher={dispatcher}
        onDismissed={noop}
        signInState={{
          kind: SignInStep.Authentication,
          endpoint,
          apiType,
          error: null,
          loading: false,
          resultCallback: noop,
        }}
      />
    )
  }

  for (const [apiType, name, endpoint] of providers) {
    it(`explains that ${name} OAuth is unavailable and disables Continue`, t => {
      stubIpcSend(t)
      renderDialog(apiType, endpoint)
      assert.ok(screen.getByText(getOAuthUnavailableMessage(apiType) ?? ''))
      const button = screen.getByRole('button', {
        name: /continue with browser/i,
        hidden: true,
      })
      assert.strictEqual(button.getAttribute('aria-disabled'), 'true')
    })
  }

  it('leaves GitHub.com browser sign-in enabled', t => {
    stubIpcSend(t)
    renderDialog('dotcom', 'https://api.github.com')
    const button = screen.getByRole('button', {
      name: /continue with browser/i,
      hidden: true,
    })
    assert.strictEqual(button.getAttribute('aria-disabled'), null)
  })
})

describe('Add account menu with third-party OAuth unavailable', () => {
  function captureMenu(t: TestContext) {
    const menus = new Array<ReadonlyArray<ISerializableMenuItem>>()
    t.mock.method(
      ipcRenderer,
      'invoke',
      async (_channel: string, items: ReadonlyArray<ISerializableMenuItem>) => {
        menus.push(items)
        return null
      }
    )
    return menus
  }

  function renderAccounts(
    props: Partial<React.ComponentProps<typeof Accounts>> = {}
  ) {
    const noop = () => {}
    return render(
      <Accounts
        accounts={[]}
        onDotComSignIn={noop}
        onEnterpriseSignIn={noop}
        onBitbucketSignIn={noop}
        onGitLabSignIn={noop}
        onCodebergSignIn={noop}
        onGiteaSignIn={noop}
        onSelfHostedSignIn={noop}
        onLogout={noop}
        onManageRepositories={noop}
        {...props}
      />
    )
  }

  const enabledByLabel = (items: ReadonlyArray<ISerializableMenuItem>) =>
    new Map(
      items
        .filter(i => i.type !== 'separator')
        .map(i => [i.label?.toLowerCase(), i.enabled !== false])
    )

  it('disables the OAuth items and keeps GitHub and self-hosted items enabled', async t => {
    const menus = captureMenu(t)
    renderAccounts()
    fireEvent.click(screen.getByRole('button', { name: /add account/i }))
    await waitFor(() => assert.strictEqual(menus.length, 1))

    const enabled = enabledByLabel(menus[0])
    for (const label of [
      'bitbucket (oauth unavailable)',
      'gitlab (oauth unavailable)',
      'codeberg (oauth unavailable)',
      'gitea (oauth unavailable)',
    ]) {
      assert.strictEqual(enabled.get(label), false, label)
    }
    for (const label of [
      'github.com',
      'github enterprise',
      'self-hosted gitlab',
      'self-hosted forgejo',
      'self-hosted gitea',
    ]) {
      assert.strictEqual(enabled.get(label), true, label)
    }
  })

  it('enables the OAuth items when a provider is configured', async t => {
    const menus = captureMenu(t)
    renderAccounts({ isOAuthAvailable: apiType => apiType === 'gitlab' })
    fireEvent.click(screen.getByRole('button', { name: /add account/i }))
    await waitFor(() => assert.strictEqual(menus.length, 1))

    const enabled = enabledByLabel(menus[0])
    assert.strictEqual(enabled.get('gitlab'), true)
    assert.strictEqual(enabled.get('bitbucket (oauth unavailable)'), false)
    assert.strictEqual(enabled.get('codeberg (oauth unavailable)'), false)
    assert.strictEqual(enabled.get('gitea (oauth unavailable)'), false)
  })
})

describe('clone dialog with third-party OAuth unavailable', () => {
  const tabs = [
    [CloneRepositoryTab.Bitbucket, 'bitbucket'],
    [CloneRepositoryTab.GitLab, 'gitlab'],
    [CloneRepositoryTab.Forgejo, 'forgejo'],
    [CloneRepositoryTab.Gitea, 'gitea'],
  ] as const

  for (const [tab, apiType] of tabs) {
    it(`shows why the ${apiType} tab cannot sign in and disables its Sign in button`, async t => {
      stubIpcSend(t)
      // The dialog reads the default clone location when it opens.
      const originalDefaultDir = localStorage.getItem('last-clone-location')
      t.after(() => {
        if (originalDefaultDir === null) {
          localStorage.removeItem('last-clone-location')
        } else {
          setDefaultDir(originalDefaultDir)
        }
      })
      setDefaultDir(await createTempDirectory(t))
      const unexpectedSignIn = () => assert.fail('Unexpected sign-in')
      const dispatcher = {
        clone: t.mock.fn(),
        closeFoldout: t.mock.fn(),
        showBitbucketSignInDialog: unexpectedSignIn,
        showGitLabSignInDialog: unexpectedSignIn,
        showCodebergSignInDialog: unexpectedSignIn,
        showGiteaSignInDialog: unexpectedSignIn,
      } as unknown as Dispatcher

      render(
        <CloneRepository
          dispatcher={dispatcher}
          onDismissed={t.mock.fn()}
          accounts={[]}
          initialURL={null}
          selectedTab={tab}
          selectedAccount={null}
          onTabSelected={t.mock.fn()}
          apiRepositories={new Map()}
          onRefreshRepositories={t.mock.fn()}
          isTopMost={true}
        />
      )

      assert.ok(screen.getByText(getOAuthUnavailableMessage(apiType) ?? ''))
      const button = screen.getByRole('button', {
        name: /^sign in$/i,
        hidden: true,
      })
      assert.strictEqual(button.getAttribute('aria-disabled'), 'true')
      fireEvent.click(button)
    })
  }
})
