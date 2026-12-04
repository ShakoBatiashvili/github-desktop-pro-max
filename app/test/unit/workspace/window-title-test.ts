import { describe, it } from 'node:test'
import assert from 'node:assert'

import { windowTitleFor } from '../../../src/ui/workspace/window-title'
import { Repository } from '../../../src/models/repository'
import { CloningRepository } from '../../../src/models/cloning-repository'

describe('windowTitleFor', () => {
  it('title shows the alias when set', () => {
    const aliased = new Repository('/repos/api', 2, null, false, 'Backend')
    const plain = new Repository('/repos/api', 2, null, false)

    assert.strictEqual(
      windowTitleFor(aliased),
      'Backend - GitHub Desktop Pro Max'
    )
    assert.strictEqual(windowTitleFor(plain), 'api - GitHub Desktop Pro Max')
  })

  it('title shows the name of a cloning repository', () => {
    const cloning = new CloningRepository(
      '/repos/new-folder',
      'https://github.com/octo/new.git'
    )

    assert.strictEqual(windowTitleFor(cloning), 'new - GitHub Desktop Pro Max')
  })

  it('title without a repository is the product name', () => {
    assert.strictEqual(windowTitleFor(null), 'GitHub Desktop Pro Max')
    assert.strictEqual(windowTitleFor(undefined), 'GitHub Desktop Pro Max')
  })
})
