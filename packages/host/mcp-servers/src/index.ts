/** Host Remote for profile-owned MCP server configuration. */

import type { Context, FiberState } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import Schema from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { fileURLToPath } from 'node:url'
import type {} from 'zod'
import {
  collectMcpRows,
  hasJavaScriptExpression,
  mcpServerEntryId,
  mutatePatchFile,
  parseMcpServerConfig,
  readPatchFile,
  readServerName,
  readTransport,
  removeMcpRow,
  upsertMcpRow,
} from './patch-store.ts'
import type {
  McpServerConfigView,
  McpServerEntryId,
  McpServerRemoveInput,
  McpServerRuntimeState,
  McpServersMutationResult,
  McpServersSnapshot,
  McpServerUpsertInput,
} from './types.ts'

export type * from './types.ts'

/** Explicit patch target for non-profile test or embedding contexts. */
export interface Config {
  /** Absolute patch-list file; omit to use the active launcher profile. */
  readonly patchFile?: string
}

/** User-facing plugin configuration. */
export const Config: Schema<Config> = Schema.object({
  patchFile: Schema.string().min(1).role('path'),
})

/** Runtime mirror: FiberState is a cross-package const enum. */
const FIBER_STATE = {
  PENDING: 0 as FiberState.PENDING,
  LOADING: 1 as FiberState.LOADING,
  ACTIVE: 2 as FiberState.ACTIVE,
  FAILED: 3 as FiberState.FAILED,
  DISPOSED: 4 as FiberState.DISPOSED,
  UNLOADING: 5 as FiberState.UNLOADING,
} as const

type McpFiberPhase = McpServerRuntimeState['fiberPhase']

/** Optional tool-registry face used only for current-name projection. */
interface ToolCatalog {
  schemas(): Iterable<{ readonly name: string }>
}

/** Complete projection of root Loader states. */
const FIBER_PHASE = {
  [FIBER_STATE.PENDING]: 'pending',
  [FIBER_STATE.LOADING]: 'loading',
  [FIBER_STATE.ACTIVE]: 'active',
  [FIBER_STATE.FAILED]: 'failed',
  [FIBER_STATE.DISPOSED]: null,
  [FIBER_STATE.UNLOADING]: 'unloading',
} as const satisfies Record<FiberState, McpFiberPhase>

/** Select the active profile layer owned by this process. */
function resolvePatchFile(ctx: Context, config: Config): string {
  if (config.patchFile !== undefined && config.patchFile.length > 0) return config.patchFile
  const profilePatchPath = (ctx as Context & { readonly dshProfilePatchPath?: unknown }).dshProfilePatchPath
  if (typeof profilePatchPath === 'string' && profilePatchPath.length > 0) return profilePatchPath
  if (ctx.baseUrl !== undefined) return fileURLToPath(new URL('./cordis.patch.yml', ctx.baseUrl))
  throw new Error(
    'mcp-servers: no active profile directory; boot through dsh or configure patchFile explicitly',
  )
}

/** Project one stored row without sending raw expression nodes to the browser. */
function configView(row: { readonly id: string } & Record<string, unknown>): McpServerConfigView {
  const base = {
    entryId: mcpServerEntryId(row.id),
    serverName: readServerName(row) ?? null,
    transport: readTransport(row) ?? null,
  }
  if (hasJavaScriptExpression((row as { config?: unknown }).config)) {
    return { ...base, editable: false, config: null, readOnlyReason: 'dynamic-config' }
  }
  try {
    return { ...base, editable: true, config: parseMcpServerConfig(row) }
  } catch {
    return { ...base, editable: false, config: null, readOnlyReason: 'invalid-config' }
  }
}

/** Remote-only gateway for listing and atomically mutating profile-owned MCP rows. */
export class McpServersGateway extends TypertRemoteService {
  static inject = ['loader']
  static Config = Config

  /** Absolute profile patch-list file read and mutated by this gateway. */
  readonly patchFile: string

  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'mcpServers')
    this.patchFile = resolvePatchFile(ctx, config)
  }

  /** Read runtime state using exact Loader identity and the optional tool registry. */
  private runtimeState(entryId: McpServerEntryId, serverName: string | null): McpServerRuntimeState {
    const entry = [...this.ctx.loader.entries()].find(candidate => candidate.id === entryId)
    const fiberPhase = entry?.fiber === undefined ? null : FIBER_PHASE[entry.fiber.state]
    let toolCount = 0
    const tools = this.ctx.get('tools') as ToolCatalog | undefined
    if (tools !== undefined && serverName !== null) {
      for (const schema of tools.schemas()) {
        if (schema.name.startsWith(`mcp__${serverName}__`)) toolCount += 1
      }
    }
    return {
      fiberPhase,
      enabled: entry === undefined ? null : !entry.disabled,
      toolCount,
      connected: toolCount > 0,
    }
  }

  /** Project one parsed patch list and current runtime state. */
  private snapshotFrom(patches: Awaited<ReturnType<typeof readPatchFile>>['patches']): McpServersSnapshot {
    return {
      servers: collectMcpRows(patches).map(({ row }) => {
        const config = configView(row)
        return { config, runtime: this.runtimeState(config.entryId, config.serverName) }
      }),
    }
  }

  /**
   * Read configured MCP servers and their current Loader/tool state.
   *
   * @returns Point-in-time configuration and runtime state.
   */
  @Remote('list')
  async list(): Promise<McpServersSnapshot> {
    return this.snapshotFrom((await readPatchFile(this.patchFile)).patches)
  }

  /**
   * Add a server or replace the exact literal row supplied by the client.
   *
   * @param input - New literal configuration and optional stable row id.
   * @returns The committed configuration and current runtime state.
   */
  @Remote('upsert')
  async upsert(input: McpServerUpsertInput): Promise<McpServersMutationResult> {
    const next = await mutatePatchFile(this.patchFile, patches => upsertMcpRow(patches, input))
    return { snapshot: this.snapshotFrom(next) }
  }

  /**
   * Remove the exact profile-owned MCP row supplied by the client.
   *
   * @param input - Stable id of the row to remove.
   * @returns The committed configuration and current runtime state.
   */
  @Remote('removeServer')
  async removeServer(input: McpServerRemoveInput): Promise<McpServersMutationResult> {
    const next = await mutatePatchFile(this.patchFile, patches => removeMcpRow(patches, input.entryId))
    return { snapshot: this.snapshotFrom(next) }
  }
}

export default McpServersGateway
