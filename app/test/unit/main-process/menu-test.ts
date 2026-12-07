import { describe, it } from 'node:test'
import assert from 'node:assert'
import {
  ensureItemIds,
  buildDefaultMenuTemplate,
} from '../../../src/main-process/menu'
import type { MenuLabelsEvent } from '../../../src/models/menu-labels'

/** Extract the Windows-style access key from a menu item label, if any. */
function getAccessKey(label: string): string | null {
  const m = label.match(/(?<!&)&([^&])/)
  return m ? m[1].toLowerCase() : null
}

type DuplicateAccessKey = {
  readonly menuPath: string
  readonly accessKey: string
  readonly firstLabel: string
  readonly secondLabel: string
}

/**
 * Recursively walk a menu template and collect any duplicate access keys
 * within the same submenu level.
 */
function findDuplicateAccessKeys(
  items: ReadonlyArray<Electron.MenuItemConstructorOptions>,
  menuPath = 'root'
): ReadonlyArray<DuplicateAccessKey> {
  const duplicates: DuplicateAccessKey[] = []
  const seenKeys = new Map<string, string>()

  for (const item of items) {
    if (item.type === 'separator') {
      continue
    }
    if (item.visible === false) {
      continue
    }

    const label = item.label
    if (label !== undefined) {
      const accessKey = getAccessKey(label)
      if (accessKey !== null) {
        const existingLabel = seenKeys.get(accessKey)
        if (existingLabel !== undefined) {
          duplicates.push({
            menuPath,
            accessKey,
            firstLabel: existingLabel,
            secondLabel: label,
          })
        } else {
          seenKeys.set(accessKey, label)
        }
      }
    }

    const submenu = item.submenu
    if (submenu !== undefined && Array.isArray(submenu)) {
      const childPath =
        label !== undefined ? `${menuPath} > ${label}` : menuPath
      duplicates.push(...findDuplicateAccessKeys(submenu, childPath))
    }
  }

  return duplicates
}

describe('main-process menu', () => {
  describe('ensureItemIds', () => {
    it('leaves explicitly specified ids', () => {
      const template: Electron.MenuItemConstructorOptions[] = [
        { label: 'File', id: 'foo' },
      ]

      ensureItemIds(template)

      assert.equal(template[0].id, 'foo')
    })

    it('assigns ids to items which lack it', () => {
      const template: Electron.MenuItemConstructorOptions[] = [
        { label: 'File' },
      ]

      ensureItemIds(template)

      assert.equal(template[0].id, '@.File')
    })

    it('assigns ids recursively', () => {
      const template: Electron.MenuItemConstructorOptions[] = [
        {
          label: 'File',
          id: 'foo',
          submenu: [
            { label: 'Open' },
            { label: 'Close' },
            {
              label: 'More',
              submenu: [{ label: 'Even more' }],
            },
          ],
        },
      ]

      ensureItemIds(template)

      assert.equal(template[0].id, 'foo')

      const firstSubmenu = template[0]
        .submenu as Electron.MenuItemConstructorOptions[]

      assert.equal(firstSubmenu[0].id, 'foo.Open')
      assert.equal(firstSubmenu[1].id, 'foo.Close')
      assert.equal(firstSubmenu[2].id, 'foo.More')

      const secondSubmenu = firstSubmenu[2]
        .submenu as Electron.MenuItemConstructorOptions[]

      assert.equal(secondSubmenu[0].id, 'foo.More.Even more')
    })

    it('handles duplicate generated ids', () => {
      const template: Electron.MenuItemConstructorOptions[] = [
        { label: 'foo' },
        { label: 'foo' },
      ]

      ensureItemIds(template)

      assert.equal(template[0].id, '@.foo')
      assert.equal(template[1].id, '@.foo1')
    })
  })

  describe('getAccessKey handles escaped ampersands', () => {
    it('does not treat && as an access key prefix', () => {
      // "Save && Upload" has a literal ampersand, no access key
      assert.equal(getAccessKey('Save && Upload'), null)
    })

    it('does not treat && at start of word as access key', () => {
      // "Ben&&Jerrys" has a literal ampersand, no access key
      assert.equal(getAccessKey('Ben&&Jerrys'), null)
    })

    it('extracts access key after escaped ampersand', () => {
      // "Save && &Upload" has a literal ampersand AND an access key 'u'
      assert.equal(getAccessKey('Save && &Upload'), 'u')
    })

    it('extracts normal access key correctly', () => {
      assert.equal(getAccessKey('&File'), 'f')
      assert.equal(getAccessKey('E&xit'), 'x')
    })
  })

  describe('buildDefaultMenuTemplate', () => {
    it('offers Copilot handoff in production without preview features', t => {
      const preview = process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
      const originalGlobals = {
        __DEV__,
        __RELEASE_CHANNEL__,
      }

      t.after(() => {
        Object.assign(globalThis, originalGlobals)
        if (preview === undefined) {
          delete process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
        } else {
          process.env.GITHUB_DESKTOP_PREVIEW_FEATURES = preview
        }
      })

      delete process.env.GITHUB_DESKTOP_PREVIEW_FEATURES
      Object.assign(globalThis, {
        __DEV__: false,
        __RELEASE_CHANNEL__: 'production',
      })

      const template = buildDefaultMenuTemplate(baseParams)
      const repository = template.find(item => item.id === 'repository')
      assert.ok(Array.isArray(repository?.submenu))
      assert.ok(
        repository.submenu.some(item => item.id === 'open-in-copilot-app')
      )
    })

    // The boolean parameters that affect which labels (and therefore access
    // keys) appear in the menu. We generate all 2^N combinations to ensure no
    // state produces a duplicate access key in any submenu.
    const variantKeys = [
      'isStashedChangesVisible',
      'isChangesFilterVisible',
      'hasCurrentPullRequest',
      'askForConfirmationOnRepositoryRemoval',
      'askForConfirmationWhenStashingAllChanges',
      'isForcePushForCurrentRepository',
      'askForConfirmationOnForcePush',
    ] as const

    type VariantKey = typeof variantKeys[number]

    const baseParams: MenuLabelsEvent = {
      selectedShell: null,
      selectedExternalEditor: null,
      askForConfirmationOnForcePush: false,
      askForConfirmationOnRepositoryRemoval: false,
      gitHubRepositoryType: null,
      gitHubRepositoryEndpoint: null,
    }

    it('provides Copilot handoff without replacing the editor command', () => {
      const template = buildDefaultMenuTemplate(baseParams)
      const repository = template.find(item => item.id === 'repository')
      assert.ok(Array.isArray(repository?.submenu))
      const copilot = repository.submenu.find(
        item => item.id === 'open-in-copilot-app'
      )
      assert.ok(copilot)
      assert.strictEqual(copilot.accelerator, 'CmdOrCtrl+Shift+J')
      assert.ok(
        repository.submenu.indexOf(copilot) <
          repository.submenu.findIndex(
            item => item.id === 'open-with-external-editor'
          )
      )
      assert.ok(
        repository.submenu.some(item => item.id === 'open-external-editor')
      )
    })

    const submenuOf = (
      template: ReadonlyArray<Electron.MenuItemConstructorOptions>,
      find: (item: Electron.MenuItemConstructorOptions) => boolean
    ) => {
      const submenu = template.find(find)?.submenu
      assert.ok(Array.isArray(submenu))
      return submenu as ReadonlyArray<Electron.MenuItemConstructorOptions>
    }

    /** Every accelerator in the template, submenus included. */
    const acceleratorsOf = (
      items: ReadonlyArray<Electron.MenuItemConstructorOptions>
    ): ReadonlyArray<string> =>
      items.flatMap(item => [
        ...(typeof item.accelerator === 'string' ? [item.accelerator] : []),
        ...(Array.isArray(item.submenu) ? acceleratorsOf(item.submenu) : []),
      ])

    // The labels below and the Window menu are the macOS ones.
    const macOnly = { skip: process.platform !== 'darwin' }

    it('the File menu has Close Tab on CmdOrCtrl+W', macOnly, () => {
      const template = buildDefaultMenuTemplate(baseParams)
      const file = submenuOf(template, item => item.label === 'File')
      const ids = file.map(item => item.id)

      const closeTab = file.find(item => item.id === 'close-tab')
      assert.ok(closeTab !== undefined)
      assert.strictEqual(closeTab.label, 'Close Tab')
      assert.strictEqual(closeTab.accelerator, 'CmdOrCtrl+W')
      assert.strictEqual(typeof closeTab.click, 'function')
      assert.strictEqual(
        ids.indexOf('close-tab'),
        ids.indexOf('new-window') + 1
      )
    })

    it('the window close item is on CmdOrCtrl+Alt+Shift+W', macOnly, () => {
      const template = buildDefaultMenuTemplate(baseParams)
      const windowMenu = submenuOf(template, item => item.role === 'window')
      const close = windowMenu.find(item => item.role === 'close')

      assert.ok(close !== undefined)
      assert.strictEqual(close.accelerator, 'CmdOrCtrl+Alt+Shift+W')
    })

    it(
      'the Window menu has Move Tab to New Window without an accelerator',
      macOnly,
      () => {
        const template = buildDefaultMenuTemplate(baseParams)
        const windowMenu = submenuOf(template, item => item.role === 'window')
        const move = windowMenu.find(
          item => item.id === 'move-tab-to-new-window'
        )

        assert.ok(move !== undefined)
        assert.strictEqual(move.label, 'Move Tab to New Window')
        assert.strictEqual(move.accelerator, undefined)
        assert.strictEqual(typeof move.click, 'function')

        // After the close item, set off by a separator on each side.
        assert.deepStrictEqual(
          windowMenu.map(item =>
            item.type === 'separator' ? 'separator' : item.role ?? item.id
          ),
          [
            'minimize',
            'zoom',
            'close',
            'separator',
            'move-tab-to-new-window',
            'separator',
            'front',
          ]
        )
      }
    )

    it(
      'the View menu has Split Tab Right, Show Next Tab and Show Previous Tab',
      macOnly,
      () => {
        const template = buildDefaultMenuTemplate(baseParams)
        const view = submenuOf(template, item => item.label === 'View')
        const tail = view.slice(-4)

        assert.strictEqual(tail[0].type, 'separator')
        assert.deepStrictEqual(
          tail.slice(1).map(item => [item.id, item.label, item.accelerator]),
          [
            ['split-tab-right', 'Split Tab Right', 'CmdOrCtrl+\\'],
            ['show-next-tab', 'Show Next Tab', 'CmdOrCtrl+Shift+]'],
            ['show-previous-tab', 'Show Previous Tab', 'CmdOrCtrl+Shift+['],
          ]
        )
        for (const item of tail.slice(1)) {
          assert.strictEqual(typeof item.click, 'function')
        }
      }
    )

    it('each workspace accelerator is used exactly once', macOnly, () => {
      const accelerators = acceleratorsOf(buildDefaultMenuTemplate(baseParams))

      for (const accelerator of [
        'CmdOrCtrl+W',
        'CmdOrCtrl+\\',
        'CmdOrCtrl+Shift+]',
        'CmdOrCtrl+Shift+[',
        'CmdOrCtrl+Alt+Shift+W',
      ]) {
        assert.strictEqual(
          accelerators.filter(a => a === accelerator).length,
          1,
          accelerator
        )
      }
    })

    it('has no duplicate access keys for any combination of label-affecting parameters', () => {
      const combinationCount = 1 << variantKeys.length

      for (let bits = 0; bits < combinationCount; bits++) {
        const variantEntries = variantKeys.map(
          (key, i) => [key, !!(bits & (1 << i))] as [VariantKey, boolean]
        )

        const params: MenuLabelsEvent = {
          ...baseParams,
          ...Object.fromEntries(variantEntries),
        }

        const template = buildDefaultMenuTemplate(params)
        const duplicates = findDuplicateAccessKeys(template)

        assert.deepStrictEqual(
          duplicates,
          [],
          `Duplicate access keys found with params ${JSON.stringify(
            params
          )}: ${JSON.stringify(duplicates)}`
        )
      }
    })
  })
})
