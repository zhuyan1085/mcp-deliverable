import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { boot, PROFILE_PATCH_FILENAME, watchUserPatches } from '@deepseek-ai/dsh-app-boot'
import { afterEach, describe, expect, it } from 'vitest'
import McpServersGateway from '../src/index.ts'

const REPOSITORY_ROOT = process.cwd()
const EVERYTHING_SERVER = join(
  REPOSITORY_ROOT,
  'packages/mcp/mcp-client/node_modules/@modelcontextprotocol/server-everything/dist/index.js',
)
const PLUGIN_BASE = pathToFileURL(`${join(REPOSITORY_ROOT, 'apps/cli/node_modules')}/`).href
const requiredArtifacts = [
  'vendor/timer/lib/index.js',
  'vendor/hmr/lib/index.js',
  'packages/core/system-prompt/lib/index.js',
  'packages/core/tools/lib/index.js',
  'packages/mcp/mcp-client/lib/index.js',
].every(path => existsSync(join(REPOSITORY_ROOT, path)))

const roots: string[] = []
const previousDshHome = process.env.DSH_HOME

afterEach(async () => {
  if (previousDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousDshHome
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 45_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(`Timed out waiting for ${label}`)
}

describe.skipIf(!requiredArtifacts)('McpServersGateway profile hot reload', () => {
  it('adds and removes MCP tools through the watched profile patch', async () => {
    const root = await mkdtemp('/tmp/dsh-mcp-hmr-')
    roots.push(root)
    const dshHome = join(root, 'home')
    const profileDir = join(dshHome, 'profiles', 'mcp-hmr')
    const profileFile = join(profileDir, 'cordis.yml')
    const patchFile = join(profileDir, PROFILE_PATCH_FILENAME)
    process.env.DSH_HOME = dshHome
    await mkdir(profileDir, { recursive: true })
    await writeFile(join(profileDir, 'package.json'), `${JSON.stringify({
      name: 'dsh-profile-mcp-hmr',
      private: true,
      dependencies: {},
      dsh: { profile: { bundles: [] } },
    }, null, 2)}\n`, 'utf8')
    await writeFile(profileFile, '[]\n', 'utf8')
    await writeFile(patchFile, '[]\n', 'utf8')

    const basePatch: PatchOptions = {
      insert: [
        { id: 'timer', name: '@deepseek-ai/cordis-plugin-timer' },
        { id: 'hmr', name: '@deepseek-ai/cordis-plugin-hmr', config: { root: [] } },
        { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt' },
        { id: 'tools', name: '@deepseek-ai/dsh-tools' },
      ],
    }
    const compose = (patches: PatchOptions[]): PatchOptions[] => [structuredClone(basePatch), ...patches]
    const ctx = await boot('mcp-hmr', profileFile, compose([]), undefined, PLUGIN_BASE)

    try {
      ctx.provide('dshProfilePatchPath', patchFile)
      await watchUserPatches(ctx, { binName: 'mcp-hmr', filename: patchFile, compose })
      await ctx.plugin(McpServersGateway)
      const gateway = ctx.get('mcpServers') as McpServersGateway
      const toolNames = (): string[] => {
        const tools = ctx.get('tools') as { schemas(): Iterable<{ readonly name: string }> }
        return [...tools.schemas()].map(schema => schema.name).filter(name => name.startsWith('mcp__'))
      }

      expect(toolNames()).toEqual([])
      const created = await gateway.upsert({
        config: {
          transport: 'stdio',
          serverName: 'mcp-hmr',
          command: process.execPath,
          args: [EVERYTHING_SERVER],
          env: {},
          cwd: '',
          toolCallTimeoutMs: 30_000,
          failOnStartupError: false,
          reconnect: { enabled: true, initialDelayMs: 100, maxDelayMs: 500, maxAttempts: 3 },
        },
      })
      const entryId = created.snapshot.servers[0]!.config.entryId
      await waitFor(() => toolNames().includes('mcp__mcp-hmr__echo'), 'MCP tools to appear')
      expect(toolNames().length).toBeGreaterThanOrEqual(3)
      expect((await gateway.list()).servers[0]!.runtime.connected).toBe(true)

      await gateway.removeServer({ entryId })
      await waitFor(() => toolNames().length === 0, 'MCP tools to disappear')
      expect(await readFile(patchFile, 'utf8')).toBe('[]\n')
    } finally {
      await ctx.fiber.dispose()
    }
  }, 120_000)
})
