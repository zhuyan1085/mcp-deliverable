import { readFile } from 'node:fs/promises'
import { load } from 'js-yaml'
import { describe, expect, it } from 'vitest'

describe('installable bundle manifest', () => {
  it('declares one package-owned patch and a git-install prepare build', async () => {
    const manifest = JSON.parse(await readFile('package.json', 'utf8')) as {
      name: string
      scripts: { prepare?: string }
      dsh?: { bundle?: { patch?: string }; client?: { platform?: string } }
    }
    expect(manifest.name).toBe('@deepseek-ai/dsh-host-mcp-servers')
    expect(manifest.scripts.prepare).toContain('tsdown')
    expect(manifest.dsh).toMatchObject({
      bundle: { patch: './cordis.patch.yml' },
      client: { platform: 'web' },
    })

    expect(load(await readFile('cordis.patch.yml', 'utf8'))).toEqual([{
      insert: [{ id: 'mcp-servers', name: '@deepseek-ai/dsh-host-mcp-servers' }],
    }])
  })
})
