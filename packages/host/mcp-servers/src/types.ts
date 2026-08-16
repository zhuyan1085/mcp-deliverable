import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable Loader entry identity of one profile-owned MCP server row. */
export type McpServerEntryId = Branded<'McpServerEntryId'>

/** Transport selected by a statically readable MCP server row. */
export type McpServerTransport = 'stdio' | 'streamable-http'

/** Reason a stored row cannot be replaced safely through the form editor. */
export type McpServerReadOnlyReason = 'dynamic-config' | 'invalid-config'

/** Reconnect policy stored with one literal MCP configuration. */
export interface McpServerReconnectConfig {
  readonly enabled?: boolean
  readonly initialDelayMs?: number
  readonly maxDelayMs?: number
  readonly maxAttempts?: number
}

interface McpServerConfigCommon {
  readonly serverName: string
  readonly toolCallTimeoutMs: number
  readonly failOnStartupError: boolean
  readonly reconnect?: McpServerReconnectConfig
}

/** Literal stdio MCP configuration accepted by the Host form Remote. */
export interface McpServerStdioConfig extends McpServerConfigCommon {
  readonly transport: 'stdio'
  readonly command: string
  readonly args: string[]
  readonly env: Record<string, string>
  readonly cwd: string
}

/** Literal Streamable HTTP MCP configuration accepted by the Host form Remote. */
export interface McpServerHttpConfig extends McpServerConfigCommon {
  readonly transport: 'streamable-http'
  readonly url: string
  readonly headers: Record<string, string>
}

/** Client-safe structural mirror of the mcp-client configuration union. */
export type McpServerConfig = McpServerStdioConfig | McpServerHttpConfig

interface McpServerConfigViewBase {
  /** Stable id of the inserted Loader row. */
  readonly entryId: McpServerEntryId
  /** Tool namespace, or null when the stored value is not a literal string. */
  readonly serverName: string | null
  /** Transport, or null when the stored value is not a supported literal. */
  readonly transport: McpServerTransport | null
}

/** A literal, schema-valid row that the form can replace without losing data. */
export interface EditableMcpServerConfigView extends McpServerConfigViewBase {
  readonly editable: true
  readonly config: McpServerConfig
}

/** A dynamic or invalid row that remains visible and removable but cannot be form-edited. */
export interface ReadOnlyMcpServerConfigView extends McpServerConfigViewBase {
  readonly editable: false
  readonly config: null
  readonly readOnlyReason: McpServerReadOnlyReason
}

/** Stored configuration projected without exposing raw YAML expression nodes. */
export type McpServerConfigView = EditableMcpServerConfigView | ReadOnlyMcpServerConfigView

/** Live Loader and tool-registry state for one configured row. */
export interface McpServerRuntimeState {
  readonly fiberPhase: 'pending' | 'loading' | 'active' | 'failed' | 'unloading' | null
  /** Effective Loader enablement, or null before the row appears in Loader state. */
  readonly enabled: boolean | null
  /** Number of tools currently registered under the row's server namespace. */
  readonly toolCount: number
  /** Best-effort connection signal: at least one server-qualified tool is registered. */
  readonly connected: boolean
}

/** One profile-owned MCP row with its current runtime projection. */
export interface McpServerView {
  readonly config: McpServerConfigView
  readonly runtime: McpServerRuntimeState
}

/** Point-in-time view returned by the MCP server management Remote. */
export interface McpServersSnapshot {
  readonly servers: readonly McpServerView[]
}

/** Add a literal server, or replace the exact row named by `entryId`. */
export interface McpServerUpsertInput {
  /** Omit only for a new row. Existing edits must retain their exact identity. */
  readonly entryId?: McpServerEntryId
  readonly config: McpServerConfig
}

/** Remove the exact profile-owned MCP row. */
export interface McpServerRemoveInput {
  readonly entryId: McpServerEntryId
}

/** Mutation response after the atomic profile-layer commit. */
export interface McpServersMutationResult {
  readonly snapshot: McpServersSnapshot
}
