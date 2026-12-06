import assert from 'node:assert/strict'
import { it } from 'node:test'
import * as React from 'react'
import { Repository } from '../../../src/models/repository'
import {
  ISecretScanResult,
  PushProtectionErrorDialog,
} from '../../../src/ui/secret-scanning/push-protection-error-dialog'
import { fireEvent, render } from '../../helpers/ui/render'

it('passes the failed push repository to the bypass action', async t => {
  const electron = await import('electron')
  const originalSend = electron.ipcRenderer.send
  electron.ipcRenderer.send = () => {}
  t.after(() => {
    electron.ipcRenderer.send = originalSend
  })
  const repository = new Repository('/fixtures/failed-push', 2, null, false)
  const secret: ISecretScanResult = {
    id: 'fixture',
    description: 'Fixture Secret',
    bypassURL: 'https://example.invalid/placeholder',
    locations: [],
    requiresApproval: false,
  }
  const bypassPushProtection = t.mock.fn(
    async (_repository: Repository | null, _secret: ISecretScanResult) => null
  )
  const view = render(
    <PushProtectionErrorDialog
      repository={repository}
      secrets={[secret]}
      bypassPushProtection={bypassPushProtection}
      onDelegatedBypassLinkClick={() => {}}
      onRemediationInstructionsLinkClick={() => {}}
      onDismissed={() => {}}
    />
  )

  const bypass = view.container.querySelector(
    '[aria-label="Bypass Fixture Secret"]'
  )
  assert.ok(bypass !== null)
  fireEvent.click(bypass)
  assert.deepStrictEqual(
    bypassPushProtection.mock.calls.map(call => call.arguments),
    [[repository, secret]]
  )
})
