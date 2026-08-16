/** Profile patch-layer persistence for MCP server management. */

import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import * as yaml from 'js-yaml'
import { entryListSchema, type PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { Config as McpServerConfigSchema } from '@deepseek-ai/dsh-mcp-client'
import type { Config as ClientMcpConfig } from '@deepseek-ai/dsh-mcp-client'
import type { McpServerConfig, McpServerEntryId, McpServerTransport } from './types.ts'

/** Module name owned by every managed insert row. */
export const MCP_CLIENT_MODULE = '@deepseek-ai/dsh-mcp-client'

/** Parsed profile patch document. */
export interface PatchFile {
  readonly path: string
  readonly patches: PatchOptions[]
}

/** Location of one managed row in a patch list. */
export interface McpRowRef {
  readonly patchIndex: number
  readonly rowIndex: number
  readonly row: { readonly id: string } & Record<string, unknown>
}

/**
 * Brand an entry id after reading it from the Loader patch format.
 *
 * @param value - Non-empty Loader entry id.
 * @returns Branded MCP server entry id.
 */
export function mcpServerEntryId(value: string): McpServerEntryId {
  return value as McpServerEntryId
}

/**
 * Test whether an insert row belongs to the MCP client plugin.
 *
 * @param row - Parsed patch row.
 * @returns Whether the row has the managed module name and a non-empty id.
 */
export function isMcpServerRow(row: unknown): row is { id: string } & Record<string, unknown> {
  if (typeof row !== 'object' || row === null) return false
  const candidate = row as Record<string, unknown>
  return candidate.name === MCP_CLIENT_MODULE
    && typeof candidate.id === 'string'
    && candidate.id.length > 0
}

/**
 * Read a literal server namespace without resolving `!!js` expressions.
 *
 * @param row - Parsed patch row.
 * @returns Literal namespace, or `undefined` when it is absent or dynamic.
 */
export function readServerName(row: unknown): string | undefined {
  const config = (row as { config?: unknown } | null)?.config
  if (typeof config !== 'object' || config === null) return undefined
  const value = (config as Record<string, unknown>).serverName
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/**
 * Read a supported literal transport without inventing a default for dynamic data.
 *
 * @param row - Parsed patch row.
 * @returns Literal supported transport, or `undefined`.
 */
export function readTransport(row: unknown): McpServerTransport | undefined {
  const config = (row as { config?: unknown } | null)?.config
  if (typeof config !== 'object' || config === null) return undefined
  const value = (config as Record<string, unknown>).transport
  return value === 'stdio' || value === 'streamable-http' ? value : undefined
}

/**
 * Test whether a stored value contains an include `!!js` expression node.
 *
 * @param value - Parsed YAML value.
 * @returns Whether the value or a descendant is an expression node.
 */
export function hasJavaScriptExpression(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (!Array.isArray(value)
    && typeof (value as Record<string, unknown>).__jsExpr === 'string') return true
  return Object.values(value).some(hasJavaScriptExpression)
}

/**
 * Validate a managed row's literal mcp-client configuration.
 *
 * @param row - Parsed managed patch row.
 * @returns Validated literal MCP client configuration.
 */
export function parseMcpServerConfig(row: unknown): McpServerConfig {
  const config = (row as { config?: unknown } | null)?.config
  if (config === undefined || config === null) {
    throw new Error('mcp-servers: MCP row has no config')
  }
  return McpServerConfigSchema(config as ClientMcpConfig)
}

/**
 * Read a profile patch document; a missing file is an empty layer.
 *
 * @param path - Absolute patch-list file path.
 * @returns Parsed patch list and its source path.
 */
export async function readPatchFile(path: string): Promise<PatchFile> {
  let content: string
  try {
    content = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return { path, patches: [] }
    throw error
  }
  const parsed = yaml.load(content, { schema: entryListSchema })
  if (!Array.isArray(parsed)) {
    throw new Error(`mcp-servers: patch file ${path} must contain a top-level YAML array`)
  }
  return { path, patches: parsed as PatchOptions[] }
}

/**
 * Collect managed rows in stable file order.
 *
 * @param patches - Parsed profile patch list.
 * @returns Managed rows with their exact list positions.
 */
export function collectMcpRows(patches: readonly PatchOptions[]): McpRowRef[] {
  const rows: McpRowRef[] = []
  patches.forEach((patch, patchIndex) => {
    const insert = (patch as { insert?: unknown }).insert
    if (!Array.isArray(insert)) return
    insert.forEach((row, rowIndex) => {
      if (isMcpServerRow(row)) rows.push({ patchIndex, rowIndex, row })
    })
  })
  return rows
}

/**
 * Find a managed row by exact stable entry id.
 *
 * @param patches - Parsed profile patch list.
 * @param entryId - Stable Loader entry id.
 * @returns Matching row and position, or `undefined`.
 */
export function findMcpRowById(
  patches: readonly PatchOptions[], entryId: McpServerEntryId,
): McpRowRef | undefined {
  return collectMcpRows(patches).find(ref => ref.row.id === entryId)
}

/**
 * Produce the conventional id for a new row.
 *
 * @param serverName - Valid MCP tool namespace.
 * @returns Conventional stable Loader entry id.
 */
export function defaultEntryId(serverName: string): McpServerEntryId {
  return mcpServerEntryId(`mcp-${serverName}`)
}

/** Whether any inserted Loader row already owns an id. */
function hasInsertedId(patches: readonly PatchOptions[], entryId: string): boolean {
  return patches.some((patch) => {
    const insert = (patch as { insert?: unknown }).insert
    return Array.isArray(insert) && insert.some((row) => {
      return typeof row === 'object' && row !== null
        && (row as Record<string, unknown>).id === entryId
    })
  })
}

/** Schemastery normalizes object fields in place, while Typert freezes readonly Remote inputs. */
function normalizeMcpServerConfig(config: McpServerConfig): McpServerConfig {
  return McpServerConfigSchema(structuredClone(config))
}

/**
 * Add a new literal row or replace the exact editable row supplied by the caller.
 *
 * @param patches - Parsed profile patch list.
 * @param input - Literal configuration and optional row identity.
 * @returns Cloned patch list containing the mutation.
 */
export function upsertMcpRow(
  patches: readonly PatchOptions[],
  input: { readonly entryId?: McpServerEntryId; readonly config: McpServerConfig },
): PatchOptions[] {
  const config = normalizeMcpServerConfig(input.config)
  const next = structuredClone(patches) as PatchOptions[]
  const sameName = collectMcpRows(next).find(ref => readServerName(ref.row) === config.serverName)

  if (input.entryId !== undefined) {
    const existing = findMcpRowById(next, input.entryId)
    if (existing === undefined) {
      throw new Error(`mcp-servers: entry ${JSON.stringify(input.entryId)} no longer exists; refresh and retry`)
    }
    if (hasJavaScriptExpression((existing.row as { config?: unknown }).config)) {
      throw new Error(`mcp-servers: entry ${JSON.stringify(input.entryId)} uses !!js and is read-only in the form editor`)
    }
    if (sameName !== undefined && sameName.row.id !== input.entryId) {
      throw new Error(`mcp-servers: serverName ${JSON.stringify(config.serverName)} is already configured`)
    }
    const insert = (next[existing.patchIndex] as { insert: unknown[] }).insert
    insert[existing.rowIndex] = { ...existing.row, id: input.entryId, name: MCP_CLIENT_MODULE, config }
    return next
  }

  if (sameName !== undefined) {
    throw new Error(`mcp-servers: serverName ${JSON.stringify(config.serverName)} is already configured`)
  }
  const entryId = defaultEntryId(config.serverName)
  if (hasInsertedId(next, entryId)) {
    throw new Error(`mcp-servers: Loader entry id ${JSON.stringify(entryId)} is already in use`)
  }
  next.push({ insert: [{ id: entryId, name: MCP_CLIENT_MODULE, config }] })
  return next
}

/**
 * Remove one exact managed row and discard an insert patch left empty by the removal.
 *
 * @param patches - Parsed profile patch list.
 * @param entryId - Stable Loader entry id to remove.
 * @returns Cloned patch list without the row.
 */
export function removeMcpRow(
  patches: readonly PatchOptions[], entryId: McpServerEntryId,
): PatchOptions[] {
  const next = structuredClone(patches) as PatchOptions[]
  const existing = findMcpRowById(next, entryId)
  if (existing === undefined) {
    throw new Error(`mcp-servers: entry ${JSON.stringify(entryId)} no longer exists; refresh and retry`)
  }
  const patch = next[existing.patchIndex] as { insert: unknown[] }
  patch.insert.splice(existing.rowIndex, 1)
  if (patch.insert.length === 0) next.splice(existing.patchIndex, 1)
  return next
}

/**
 * Serialize through the include schema so expression nodes remain tagged expressions.
 *
 * @param patches - Profile patch list.
 * @returns Loadable YAML document.
 */
export function serializePatches(patches: readonly PatchOptions[]): string {
  return yaml.dump(patches, { schema: entryListSchema, noRefs: true })
}

/**
 * Atomically commit an already-computed profile patch list with owner-only permissions.
 *
 * @param path - Absolute patch-list file path.
 * @param patches - Complete replacement patch list.
 */
export async function writePatchFile(path: string, patches: readonly PatchOptions[]): Promise<void> {
  await writeFileAtomic(path, serializePatches(patches), { mode: 0o600, dirMode: 0o700 })
}

/**
 * Serialize the complete read-modify-write cycle against other process writers.
 *
 * @param path - Absolute patch-list file path.
 * @param mutate - Pure mutation applied while the file lock is held.
 * @returns Committed patch list.
 */
export async function mutatePatchFile(
  path: string,
  mutate: (patches: readonly PatchOptions[]) => PatchOptions[],
): Promise<PatchOptions[]> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  return withFileLock(path, async () => {
    const current = await readPatchFile(path)
    const next = mutate(current.patches)
    await writePatchFile(path, next)
    return next
  })
}
