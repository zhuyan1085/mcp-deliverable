// @vitest-environment jsdom
import { cleanup } from '@testing-library/react'
import { Context, Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import type { McpServersSnapshot } from '@deepseek-ai/dsh-api-remotes/client'
import { McpServersSettingsTab } from '../src/client/McpServersSettingsTab.tsx'
import { apply, inject, NS } from '../src/client/index.ts'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

const EMPTY: McpServersSnapshot = { servers: [] }

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  class RemoteService extends Service {
    constructor(serviceCtx: Context) { super(serviceCtx, 'remote') }
  }
  new RemoteService(ctx)
  const list = vi.fn(async () => ({ ok: true as const, value: EMPTY }))
  const upsert = vi.fn(async () => ({ ok: true as const, value: { snapshot: EMPTY } }))
  const remove = vi.fn(async () => ({ ok: true as const, value: { snapshot: EMPTY } }))
  ctx.provide('remote.mcpServers', { list, upsert, remove } as never)
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale, list }
}

function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.plugins.tab': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-mcp browser plugin', () => {
  it('declares the complete slot and Remote dependency list', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.mcpServers'])
  })

  it('registers a lazy localized tab and invokes the Remote through injected callbacks', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()
    const entry = b.slots.entries('settings.plugins.tab')[0]!
    expect(entry.component).toBe(McpServersSettingsTab)
    expect(entry.options).toMatchObject({ id: 'mcp', order: 20 })
    expect(entry.locale).toBe(NS)
    expect(resolveSlotLabel(entry.options.label)).toBe('MCP 服务器')
    expect(b.list).not.toHaveBeenCalled()

    const injected = (entry.inject as unknown as () => { list: () => Promise<McpServersSnapshot> })()
    await expect(injected.list()).resolves.toEqual(EMPTY)
    expect(b.list).toHaveBeenCalledOnce()
    await b.ctx.fiber.dispose()
  })

  it('tracks locale and late slot declarations through lifecycle effects', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)
    const stop = declare(b.slots)
    await vi.waitFor(() => { expect(b.slots.entries('settings.plugins.tab')).toHaveLength(1) })
    b.locale.setLocale('en')
    expect(resolveSlotLabel(b.slots.entries('settings.plugins.tab')[0]!.options.label)).toBe('MCP servers')
    stop()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)
    await fiber.dispose()
    await b.ctx.fiber.dispose()
  })
})
