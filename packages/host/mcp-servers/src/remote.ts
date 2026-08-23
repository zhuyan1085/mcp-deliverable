/** Self-contained Typert artifacts for Host loading and browser Remote mounting. */

import type {
  RemoteResult,
  TypertRemoteContribution,
} from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import type {
  McpServerRemoveInput,
  McpServersMutationResult,
  McpServersSnapshot,
  McpServerUpsertInput,
} from './types.ts'

const reconnect = z.object({
  enabled: z.boolean().readonly().optional(),
  initialDelayMs: z.number().readonly().optional(),
  maxDelayMs: z.number().readonly().optional(),
  maxAttempts: z.number().readonly().optional(),
}).readonly().optional()

const common = {
  serverName: z.string().readonly(),
  toolCallTimeoutMs: z.number().readonly(),
  failOnStartupError: z.boolean().readonly(),
  reconnect,
}

const serverConfig = z.union([
  z.object({
    ...common,
    transport: z.literal('stdio').readonly(),
    command: z.string().readonly(),
    args: z.array(z.string()).readonly(),
    env: z.record(z.string(), z.string()).readonly(),
    cwd: z.string().readonly(),
  }),
  z.object({
    ...common,
    transport: z.literal('streamable-http').readonly(),
    url: z.string().readonly(),
    headers: z.record(z.string(), z.string()).readonly(),
  }),
]).readonly()

const viewBase = {
  entryId: z.string().readonly(),
  serverName: z.union([z.null(), z.string()]).readonly(),
  transport: z.union([z.null(), z.literal('stdio'), z.literal('streamable-http')]).readonly(),
}

const configView = z.union([
  z.object({
    ...viewBase,
    editable: z.literal(true).readonly(),
    config: serverConfig,
  }),
  z.object({
    ...viewBase,
    editable: z.literal(false).readonly(),
    config: z.null().readonly(),
    readOnlyReason: z.union([z.literal('dynamic-config'), z.literal('invalid-config')]).readonly(),
  }),
]).readonly()

const snapshot = z.object({
  servers: z.array(z.object({
    config: configView,
    runtime: z.object({
      fiberPhase: z.union([
        z.null(),
        z.literal('pending'),
        z.literal('loading'),
        z.literal('active'),
        z.literal('failed'),
        z.literal('unloading'),
      ]).readonly(),
      enabled: z.union([z.null(), z.boolean()]).readonly(),
      toolCount: z.number().readonly(),
      connected: z.boolean().readonly(),
    }).readonly(),
  })).readonly(),
}).readonly()

const mutation = z.object({ snapshot }).readonly()
const PACKAGE_NAME = '@deepseek-ai/dsh-host-mcp-servers'
const typeSymbol = (name: string): string => `${PACKAGE_NAME}/types#${name}`

const descriptors = [
  {
    id: `${PACKAGE_NAME}#mcpServers/list`,
    service: 'mcpServers',
    namespace: 'mcpServers',
    method: 'list',
    invocation: { kind: 'direct' as const },
    parameters: [],
    result: { mode: 'strict' as const, typeSymbol: typeSymbol('McpServersSnapshot'), schema: snapshot },
  },
  {
    id: `${PACKAGE_NAME}#mcpServers/removeServer`,
    service: 'mcpServers',
    namespace: 'mcpServers',
    method: 'removeServer',
    invocation: { kind: 'direct' as const },
    parameters: [{
      name: 'input',
      wire: 'input',
      source: 'json' as const,
      codec: {
        mode: 'strict' as const,
        typeSymbol: typeSymbol('McpServerRemoveInput'),
        schema: z.object({ entryId: z.string().readonly() }),
      },
    }],
    result: { mode: 'strict' as const, typeSymbol: typeSymbol('McpServersMutationResult'), schema: mutation },
  },
  {
    id: `${PACKAGE_NAME}#mcpServers/upsert`,
    service: 'mcpServers',
    namespace: 'mcpServers',
    method: 'upsert',
    invocation: { kind: 'direct' as const },
    parameters: [{
      name: 'input',
      wire: 'input',
      source: 'json' as const,
      codec: {
        mode: 'strict' as const,
        typeSymbol: typeSymbol('McpServerUpsertInput'),
        schema: z.object({ entryId: z.string().readonly().optional(), config: serverConfig }),
      },
    }],
    result: { mode: 'strict' as const, typeSymbol: typeSymbol('McpServersMutationResult'), schema: mutation },
  },
] as const

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteNamespaceMcpServers {
    list: () => Promise<RemoteResult<McpServersSnapshot>>
    removeServer: (input: McpServerRemoveInput) => Promise<RemoteResult<McpServersMutationResult>>
    upsert: (input: McpServerUpsertInput) => Promise<RemoteResult<McpServersMutationResult>>
  }

  interface TypertRemoteMap {
    'mcpServers/list': () => Promise<RemoteResult<McpServersSnapshot>>
    'mcpServers/removeServer': (input: McpServerRemoveInput) => Promise<RemoteResult<McpServersMutationResult>>
    'mcpServers/upsert': (input: McpServerUpsertInput) => Promise<RemoteResult<McpServersMutationResult>>
  }

  interface TypertRemoteNamespaceMap {
    mcpServers: TypertRemoteNamespaceMcpServers
  }
}

/** Browser-side contribution mounted through the existing API Gateway Remote service. */
export const TYPERT_REMOTE = {
  package: PACKAGE_NAME,
  descriptors,
} satisfies TypertRemoteContribution

/** Host-side contribution discovered through the package's `./typert` export. */
export const TYPERT = {
  package: PACKAGE_NAME,
  face: 'host',
  schemas: [],
  invocations: descriptors,
  model: { services: [], events: [], objects: [] },
}

export default TYPERT_REMOTE
