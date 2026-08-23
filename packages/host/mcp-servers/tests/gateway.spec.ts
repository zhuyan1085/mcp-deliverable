import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import McpServersGateway, { Config } from '../src/index.ts'
import { mcpServerEntryId } from '../src/patch-store.ts'
import type { McpServerConfig } from '../src/types.ts'

const roots: string[] = []
const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function stdio(serverName: string): McpServerConfig {
  return {
    transport: 'stdio', serverName, command: 'node', args: ['/srv/mcp.js'], env: {}, cwd: '',
    toolCallTimeoutMs: 60_000, failOnStartupError: false,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
  }
}

function frozenHttp(serverName: string): McpServerConfig {
  return Object.freeze({
    transport: 'streamable-http' as const,
    serverName,
    url: 'https://example.test/mcp',
    headers: Object.freeze({ 'xc-mcp-token': 'redacted' }),
    toolCallTimeoutMs: 60_000,
    failOnStartupError: false,
    reconnect: Object.freeze({
      enabled: true,
      initialDelayMs: 500,
      maxDelayMs: 30_000,
      maxAttempts: 10,
    }),
  })
}

async function harness(): Promise<{ gateway: McpServersGateway; patchFile: string }> {
  const root = await mkdtemp('/tmp/dsh-mcp-gateway-')
  roots.push(root)
  const patchFile = join(root, 'cordis.patch.yml')
  await writeFile(patchFile, '[]\n', 'utf8')
  const ctx = new Context()
  contexts.push(ctx)
  ctx.provide('dshProfilePatchPath', patchFile)
  ctx.provide('loader', {
    entries: () => [{
      id: 'custom-alpha', disabled: false, fiber: { state: 2 }, options: { name: '@deepseek-ai/dsh-mcp-client' },
    }],
  } as never)
  ctx.provide('tools', {
    schemas: () => [{ name: 'mcp__alpha__echo' }, { name: 'unrelated' }],
  } as never)
  const gateway = new McpServersGateway(ctx)
  return { gateway, patchFile }
}

describe('McpServersGateway', () => {
  it('rejects an explicitly empty patch path during config validation', () => {
    expect(() => Config({ patchFile: '' })).toThrow()
  })

  it('publishes the direct management methods and resolves the active profile path', async () => {
    const { gateway, patchFile } = await harness()
    expect(gateway.patchFile).toBe(patchFile)
    expect(remoteMethods(gateway)).toEqual([
      { method: 'list', invocation: { kind: 'direct' } },
      { method: 'upsert', invocation: { kind: 'direct' } },
      { method: 'removeServer', invocation: { kind: 'direct' } },
    ])
  })

  it('falls back to the profile directory carried by the Loader context', async () => {
    const root = await mkdtemp('/tmp/dsh-mcp-gateway-base-url-')
    roots.push(root)
    const ctx = new Context()
    contexts.push(ctx)
    ctx.baseUrl = pathToFileURL(`${root}/`).href
    ctx.provide('loader', { entries: () => [] } as never)
    const gateway = new McpServersGateway(ctx)
    expect(gateway.patchFile).toBe(join(root, 'cordis.patch.yml'))
  })

  it('retains custom entry identity across rename and projects runtime by exact id', async () => {
    const { gateway } = await harness()
    await gateway.upsert({ config: stdio('alpha') })
    const initial = await gateway.list()
    const generatedId = initial.servers[0]!.config.entryId
    expect(generatedId).toBe('mcp-alpha')
    expect(initial.servers[0]!.runtime.connected).toBe(true)
    expect(initial.servers[0]!.runtime.enabled).toBeNull()

    await gateway.removeServer({ entryId: generatedId })
    await gateway.upsert({ config: stdio('placeholder') })
    const placeholderId = (await gateway.list()).servers[0]!.config.entryId
    await gateway.upsert({ entryId: placeholderId, config: stdio('alpha') })
    const renamed = await gateway.list()
    expect(renamed.servers[0]!.config.entryId).toBe(placeholderId)
    expect(renamed.servers[0]!.runtime.connected).toBe(true)
    expect(renamed.servers[0]!.runtime.enabled).toBeNull()
  })

  it('normalizes frozen Streamable HTTP Remote input before persistence', async () => {
    const { gateway, patchFile } = await harness()
    await gateway.upsert(Object.freeze({ config: frozenHttp('nocodb') }))

    const document = await readFile(patchFile, 'utf8')
    expect(document).toContain('transport: streamable-http')
    expect(document).toContain('serverName: nocodb')
    expect(document).toContain('xc-mcp-token: redacted')
  })

  it('lists expression-bearing rows as read-only without exposing raw values', async () => {
    const { gateway, patchFile } = await harness()
    await writeFile(patchFile, `- insert:
    - id: custom-alpha
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        transport: stdio
        serverName: alpha
        command: node
        env:
          TOKEN: !!js process.env.SECRET_TOKEN
`, 'utf8')
    const snapshot = await gateway.list()
    expect(snapshot.servers[0]).toEqual({
      config: {
        entryId: mcpServerEntryId('custom-alpha'),
        serverName: 'alpha',
        transport: 'stdio',
        editable: false,
        config: null,
        readOnlyReason: 'dynamic-config',
      },
      runtime: { fiberPhase: 'active', enabled: true, toolCount: 1, connected: true },
    })
    expect(JSON.stringify(snapshot)).not.toContain('SECRET_TOKEN')
  })
})
