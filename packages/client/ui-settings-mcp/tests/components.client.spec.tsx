// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpServersSnapshot } from '../../../host/mcp-servers/src/types.ts'
import { McpServersSettingsTab, type McpServersSettingsTabProps } from '../src/client/McpServersSettingsTab.tsx'
import { en, type McpSettingsLocaleKey } from '../src/client/locales.ts'

afterEach(cleanup)

const t = ((key: McpSettingsLocaleKey, params?: Record<string, unknown>): string => {
  const template = en[key]
  return params === undefined
    ? template
    : template.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = params[name]
      return typeof value === 'string' || typeof value === 'number' ? String(value) : `{${name}}`
    })
}) as McpServersSettingsTabProps['t']

const LITERAL: McpServersSnapshot = {
  servers: [{
    config: {
      entryId: 'custom-github' as never,
      serverName: 'github',
      transport: 'stdio',
      editable: true,
      config: {
        transport: 'stdio', serverName: 'github', command: 'node', args: ['/srv/github.js'],
        env: { TOKEN: 'literal' }, cwd: '/srv', toolCallTimeoutMs: 42_000,
        failOnStartupError: true,
        reconnect: { enabled: true, initialDelayMs: 750, maxDelayMs: 45_000, maxAttempts: 8 },
      },
    },
    runtime: { fiberPhase: 'active', enabled: true, toolCount: 12, connected: true },
  }],
}

function props(overrides: Partial<McpServersSettingsTabProps> = {}): McpServersSettingsTabProps {
  return {
    t,
    list: vi.fn(async () => LITERAL),
    upsert: vi.fn(async () => ({ snapshot: LITERAL })),
    remove: vi.fn(async () => ({ snapshot: { servers: [] } })),
    ...overrides,
  } as McpServersSettingsTabProps
}

describe('McpServersSettingsTab', () => {
  it('renders runtime state and edits the exact row without losing reconnect fields', async () => {
    const upsert = vi.fn<McpServersSettingsTabProps['upsert']>(async () => ({ snapshot: LITERAL }))
    render(<McpServersSettingsTab {...props({ upsert })} />)
    await screen.findByText('github')
    expect(screen.getByRole('img', { name: en.connected })).toBeTruthy()
    expect(screen.getByText('12 tools')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Edit github' }))
    expect(screen.getByLabelText(en.reconnectInitialDelayMs)).toHaveProperty('value', '750')
    expect(screen.getByLabelText(en.reconnectMaxDelayMs)).toHaveProperty('value', '45000')
    expect(screen.getByLabelText(en.reconnectMaxAttempts)).toHaveProperty('value', '8')
    fireEvent.change(screen.getByLabelText(en.serverName), { target: { value: 'renamed' } })
    fireEvent.click(screen.getByRole('button', { name: en.save }))
    await waitFor(() => { expect(upsert).toHaveBeenCalledOnce() })
    expect(upsert.mock.calls[0]![0]).toMatchObject({
      entryId: 'custom-github',
      config: {
        serverName: 'renamed',
        failOnStartupError: true,
        reconnect: { enabled: true, initialDelayMs: 750, maxDelayMs: 45_000, maxAttempts: 8 },
      },
    })
  })

  it('keeps dynamic rows read-only while allowing exact removal', async () => {
    const snapshot: McpServersSnapshot = {
      servers: [{
        config: {
          entryId: 'dynamic-row' as never,
          serverName: 'dynamic',
          transport: 'stdio',
          editable: false,
          config: null,
          readOnlyReason: 'dynamic-config',
        },
        runtime: { fiberPhase: null, enabled: null, toolCount: 0, connected: false },
      }],
    }
    const remove = vi.fn(async () => ({ snapshot: { servers: [] } }))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<McpServersSettingsTab {...props({ list: async () => snapshot, remove })} />)
    await screen.findByText(en.readOnly)
    expect(screen.queryByRole('button', { name: 'Edit dynamic' })).toBeNull()
    expect(screen.getByText(en.dynamicConfig)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove dynamic' }))
    await waitFor(() => { expect(remove).toHaveBeenCalledWith({ entryId: 'dynamic-row' }) })
  })

  it('adds an installed stdio command and validates transport-required fields', async () => {
    const upsert = vi.fn<McpServersSettingsTabProps['upsert']>(async () => ({ snapshot: LITERAL }))
    render(<McpServersSettingsTab {...props({ list: async () => ({ servers: [] }), upsert })} />)
    await screen.findByText(en.empty)
    fireEvent.click(screen.getByRole('button', { name: en.addServer }))
    const save = screen.getByRole('button', { name: en.save }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(en.serverName), { target: { value: 'local' } })
    fireEvent.change(screen.getByLabelText(en.command), { target: { value: 'node' } })
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => { expect(upsert).toHaveBeenCalledOnce() })
    expect(upsert.mock.calls[0]![0]).toMatchObject({
      config: { transport: 'stdio', serverName: 'local', command: 'node' },
    })
  })
})
