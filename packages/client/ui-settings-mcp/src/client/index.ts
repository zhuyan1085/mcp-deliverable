/** MCP server management contribution for Web Settings. */

import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { McpServersSettingsTab, type McpServersSettingsTabInjected } from './McpServersSettingsTab.tsx'
import { en, zh, type McpSettingsLocaleKey } from './locales.ts'

export type { McpServersSettingsTabInjected, McpServersSettingsTabProps } from './McpServersSettingsTab.tsx'
export type { McpSettingsLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** MCP server configuration copy. */
    'settings.mcp': McpSettingsLocaleKey
  }
}

/** Locale namespace owned by this contribution. */
export const NS = 'settings.mcp'

/** Services required by the slot contribution and generated Remote face. */
export const inject = ['slots', 'locale', 'remote', 'remote.mcpServers']

/** Contribute the MCP server tab to Plugins settings. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-mcp: dictionaries')
  const t = ctx.locale.bind(NS)
  const list: McpServersSettingsTabInjected['list'] = async () => {
    const result = await ctx.remote.mcpServers.list()
    if (!result.ok) throw new Error(`mcpServers.list failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const upsert: McpServersSettingsTabInjected['upsert'] = async (input) => {
    const result = await ctx.remote.mcpServers.upsert(input)
    if (!result.ok) throw new Error(`mcpServers.upsert failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const remove: McpServersSettingsTabInjected['remove'] = async (input) => {
    const result = await ctx.remote.mcpServers.removeServer(input)
    if (!result.ok) throw new Error(`mcpServers.removeServer failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const injected = (): McpServersSettingsTabInjected => ({ list, upsert, remove })

  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
    name: 'settings.plugins.tab',
    id: 'mcp',
    order: 20,
    label: () => t('tab'),
    locale: NS,
    inject: injected,
  }, McpServersSettingsTab))
}
