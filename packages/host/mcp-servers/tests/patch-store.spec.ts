import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { McpServerConfig } from '../src/types.ts'
import {
  collectMcpRows,
  defaultEntryId,
  hasJavaScriptExpression,
  mcpServerEntryId,
  mutatePatchFile,
  parseMcpServerConfig,
  readPatchFile,
  removeMcpRow,
  serializePatches,
  upsertMcpRow,
} from '../src/patch-store.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function patchPath(): Promise<string> {
  const root = await mkdtemp('/tmp/dsh-mcp-patch-')
  roots.push(root)
  return join(root, 'cordis.patch.yml')
}

function stdio(serverName: string, command = 'node'): McpServerConfig {
  return {
    transport: 'stdio',
    serverName,
    command,
    args: ['/srv/mcp.js'],
    env: {},
    cwd: '',
    toolCallTimeoutMs: 60_000,
    failOnStartupError: false,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
  }
}

describe('MCP profile patch store', () => {
  it('round-trips unrelated and MCP !!js expressions', async () => {
    const path = await patchPath()
    await writeFile(path, `- insert:
    - id: foreign
      name: '@deepseek-ai/dsh-system-prompt'
      config:
        value: !!js process.env.FOREIGN
    - id: custom-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        transport: stdio
        serverName: dynamic
        command: node
        env:
          TOKEN: !!js process.env.TOKEN
`, 'utf8')
    const document = await readPatchFile(path)
    const managed = collectMcpRows(document.patches)
    expect(managed).toHaveLength(1)
    expect(hasJavaScriptExpression(managed[0]!.row.config)).toBe(true)
    const reparsed = await writeFile(path, serializePatches(document.patches), 'utf8')
      .then(() => readPatchFile(path))
    const foreign = (reparsed.patches[0] as { insert: Array<{ config: { value?: unknown; env?: Record<string, unknown> } }> }).insert
    expect(foreign[0]!.config.value).toEqual({ __jsExpr: 'process.env.FOREIGN' })
    expect(foreign[1]!.config.env?.TOKEN).toEqual({ __jsExpr: 'process.env.TOKEN' })
  })

  it('uses exact identity for edits and rejects duplicate namespaces', () => {
    const first = upsertMcpRow([], { config: stdio('alpha') })
    const entryId = defaultEntryId('alpha')
    const renamed = upsertMcpRow(first, { entryId, config: stdio('renamed', 'bun') })
    expect(collectMcpRows(renamed)).toHaveLength(1)
    expect(collectMcpRows(renamed)[0]!.row.id).toBe(entryId)
    expect(parseMcpServerConfig(collectMcpRows(renamed)[0]!.row)).toMatchObject({
      serverName: 'renamed', command: 'bun',
    })
    expect(() => upsertMcpRow(renamed, { config: stdio('renamed') }))
      .toThrow('serverName "renamed" is already configured')
    expect(() => upsertMcpRow(renamed, {
      entryId: mcpServerEntryId('missing'), config: stdio('other'),
    })).toThrow('no longer exists')
  })

  it('refuses to replace a dynamic row but removes it by exact id', async () => {
    const path = await patchPath()
    await writeFile(path, `- insert:
    - id: dynamic-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        transport: stdio
        serverName: dynamic
        command: node
        env:
          TOKEN: !!js process.env.TOKEN
`, 'utf8')
    const patches = (await readPatchFile(path)).patches
    const entryId = mcpServerEntryId('dynamic-mcp')
    expect(() => upsertMcpRow(patches, { entryId, config: stdio('dynamic') })).toThrow('uses !!js')
    expect(removeMcpRow(patches, entryId)).toEqual([])
  })

  it('serializes concurrent read-modify-write operations without losing either row', async () => {
    const path = await patchPath()
    await Promise.all([
      mutatePatchFile(path, patches => upsertMcpRow(patches, { config: stdio('alpha') })),
      mutatePatchFile(path, patches => upsertMcpRow(patches, { config: stdio('beta') })),
    ])
    const names = collectMcpRows((await readPatchFile(path)).patches)
      .map(ref => parseMcpServerConfig(ref.row).serverName)
      .sort()
    expect(names).toEqual(['alpha', 'beta'])
    expect((await readFile(path, 'utf8')).endsWith('\n')).toBe(true)
  })
})
