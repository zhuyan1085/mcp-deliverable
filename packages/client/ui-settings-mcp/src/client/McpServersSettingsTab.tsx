import { useEffect, useId, useState, type ReactNode } from 'react'
import type {
  McpServerEntryId,
  McpServerRemoveInput,
  McpServersMutationResult,
  McpServersSnapshot,
  McpServerUpsertInput,
} from '../../../../host/mcp-servers/src/types.ts'
import {
  IconEditOutline16,
  IconPlusOutline16,
  IconRefreshOutline16,
  IconTrashOutline16,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './McpServersSettingsTab.module.css'

/** Remote callbacks supplied by the registration closure. */
export interface McpServersSettingsTabInjected {
  readonly list: () => Promise<McpServersSnapshot>
  readonly upsert: (input: McpServerUpsertInput) => Promise<McpServersMutationResult>
  readonly remove: (input: McpServerRemoveInput) => Promise<McpServersMutationResult>
}

/** Props assembled by the Settings slot renderer. */
export type McpServersSettingsTabProps =
  PropsRuntime<'settings.plugins.tab'>
  & PropsLocale<'settings.mcp'>
  & InjectFace<McpServersSettingsTabInjected>

type McpServerConfig = McpServerUpsertInput['config']
type ViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: McpServersSnapshot }

interface Draft {
  readonly entryId?: McpServerEntryId
  readonly serverName: string
  readonly transport: 'stdio' | 'streamable-http'
  readonly command: string
  readonly argsText: string
  readonly env: Record<string, string>
  readonly cwd: string
  readonly url: string
  readonly headers: Record<string, string>
  readonly toolCallTimeoutMs: number
  readonly failOnStartupError: boolean
  readonly reconnect: {
    readonly enabled: boolean
    readonly initialDelayMs: number
    readonly maxDelayMs: number
    readonly maxAttempts: number
  }
}

interface EditorState {
  readonly original: Draft
  readonly draft: Draft
}

/** Default form state for a new stdio server. */
function emptyDraft(): Draft {
  return {
    serverName: '',
    transport: 'stdio',
    command: '',
    argsText: '',
    env: {},
    cwd: '',
    url: '',
    headers: {},
    toolCallTimeoutMs: 60_000,
    failOnStartupError: false,
    reconnect: { enabled: true, initialDelayMs: 500, maxDelayMs: 30_000, maxAttempts: 10 },
  }
}

/** Preserve every config field while creating a form working copy. */
function draftFromConfig(entryId: McpServerEntryId, config: McpServerConfig): Draft {
  const common = {
    entryId,
    serverName: config.serverName,
    toolCallTimeoutMs: config.toolCallTimeoutMs,
    failOnStartupError: config.failOnStartupError,
    reconnect: {
      enabled: config.reconnect?.enabled ?? true,
      initialDelayMs: config.reconnect?.initialDelayMs ?? 500,
      maxDelayMs: config.reconnect?.maxDelayMs ?? 30_000,
      maxAttempts: config.reconnect?.maxAttempts ?? 10,
    },
  }
  return config.transport === 'stdio'
    ? {
      ...common,
      transport: 'stdio',
      command: config.command,
      argsText: config.args.join('\n'),
      env: { ...config.env },
      cwd: config.cwd,
      url: '',
      headers: {},
    }
    : {
      ...common,
      transport: 'streamable-http',
      command: '',
      argsText: '',
      env: {},
      cwd: '',
      url: config.url,
      headers: { ...config.headers },
    }
}

/** Convert a valid form draft to the mcp-client discriminated union. */
function configFromDraft(draft: Draft): McpServerConfig {
  const common = {
    serverName: draft.serverName.trim(),
    toolCallTimeoutMs: draft.toolCallTimeoutMs,
    failOnStartupError: draft.failOnStartupError,
    reconnect: draft.reconnect,
  }
  return draft.transport === 'stdio'
    ? {
      ...common,
      transport: 'stdio',
      command: draft.command.trim(),
      args: draft.argsText.split('\n').map(value => value.trim()).filter(value => value.length > 0),
      env: draft.env,
      cwd: draft.cwd.trim(),
    }
    : { ...common, transport: 'streamable-http', url: draft.url.trim(), headers: draft.headers }
}

/** Stable structural comparison for save enablement. */
function sameDraft(left: Draft, right: Draft): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** Whether all client-checkable required fields are present. */
function complete(draft: Draft): boolean {
  return draft.serverName.trim().length > 0
    && (draft.transport === 'stdio' ? draft.command.trim().length > 0 : draft.url.trim().length > 0)
    && Number.isFinite(draft.toolCallTimeoutMs)
    && draft.toolCallTimeoutMs > 0
    && Number.isFinite(draft.reconnect.initialDelayMs)
    && draft.reconnect.initialDelayMs > 0
    && Number.isFinite(draft.reconnect.maxDelayMs)
    && draft.reconnect.maxDelayMs >= draft.reconnect.initialDelayMs
    && Number.isInteger(draft.reconnect.maxAttempts)
    && draft.reconnect.maxAttempts > 0
}

/** Render configured MCP servers and the literal-config editor. */
export function McpServersSettingsTab({ list, upsert, remove, t }: McpServersSettingsTabProps): ReactNode {
  const detailsPrefix = useId()
  const [request, setRequest] = useState(0)
  const [state, setState] = useState<ViewState>({ status: 'loading' })
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [saving, setSaving] = useState(false)
  const [mutationError, setMutationError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void list().then(
      (snapshot) => { if (current) setState({ status: 'ready', snapshot }) },
      () => { if (current) setState({ status: 'error' }) },
    )
    return () => { current = false }
  }, [list, request])

  const refresh = (): void => {
    setState({ status: 'loading' })
    setRequest(value => value + 1)
  }
  const beginAdd = (): void => {
    const draft = emptyDraft()
    setMutationError(null)
    setEditor({ original: draft, draft })
  }
  const beginEdit = (entryId: McpServerEntryId, config: McpServerConfig): void => {
    const draft = draftFromConfig(entryId, config)
    setMutationError(null)
    setEditor({ original: draft, draft })
  }
  const closeEditor = (): void => {
    setEditor(null)
    setMutationError(null)
  }
  const patchDraft = (patch: Partial<Draft>): void => {
    setEditor(current => current === null
      ? current
      : { ...current, draft: { ...current.draft, ...patch } })
  }
  const save = async (): Promise<void> => {
    if (editor === null || !complete(editor.draft)) {
      setMutationError(t('required'))
      return
    }
    setSaving(true)
    setMutationError(null)
    try {
      const result = await upsert({
        ...editor.draft.entryId === undefined ? {} : { entryId: editor.draft.entryId },
        config: configFromDraft(editor.draft),
      })
      setState({ status: 'ready', snapshot: result.snapshot })
      setEditor(null)
    } catch (error) {
      setMutationError(t('mutationError', { message: error instanceof Error ? error.message : String(error) }))
    } finally {
      setSaving(false)
    }
  }
  const confirmRemove = async (entryId: McpServerEntryId, name: string): Promise<void> => {
    if (!window.confirm(t('removeConfirm', { name }))) return
    setMutationError(null)
    try {
      const result = await remove({ entryId })
      setState({ status: 'ready', snapshot: result.snapshot })
      if (editor?.draft.entryId === entryId) setEditor(null)
    } catch (error) {
      setMutationError(t('mutationError', { message: error instanceof Error ? error.message : String(error) }))
    }
  }

  const servers = state.status === 'ready' ? state.snapshot.servers : []
  const dirty = editor !== null && !sameDraft(editor.original, editor.draft)

  return (
    <div className={css.section} aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <p className={css.status}>{t('loading')}</p> : null}
      {state.status === 'error' ? (
        <div className={css.failure}>
          <p role="alert">{t('loadError')}</p>
          <button type="button" onClick={refresh}>{t('retry')}</button>
        </div>
      ) : null}
      {state.status === 'ready' ? (
        <div className={css.catalog}>
          <div className={css.catalogHeading}>
            <h3>{t('heading')}</h3>
            <span data-server-count={servers.length}>{servers.length}</span>
            <button className={css.iconButton} type="button" aria-label={t('refresh')} onClick={refresh}>
              <IconRefreshOutline16 aria-hidden="true" />
            </button>
          </div>
          {servers.length === 0 ? <p className={css.status}>{t('empty')}</p> : null}
          {servers.length > 0 ? (
            <ul className={css.cards}>
              {servers.map(({ config, runtime }) => {
                const name = config.serverName ?? config.entryId
                const openEditor = editor?.draft.entryId === config.entryId ? editor : null
                const open = openEditor !== null
                const detailsId = `${detailsPrefix}-${encodeURIComponent(config.entryId)}`
                return (
                  <li className={css.card} key={config.entryId} data-mcp-entry={config.entryId} data-open={open ? 'true' : undefined}>
                    <div className={css.cardContent}>
                      <span className={css.identity}>
                        <strong title={name}>{name}</strong>
                        <code>{config.entryId}</code>
                      </span>
                      <span className={css.cardTrailing}>
                        {config.transport === null ? null : <span className={css.tag}>{config.transport}</span>}
                        {!config.editable ? <span className={css.readOnlyTag}>{t('readOnly')}</span> : null}
                        <span
                          className={css.statusDot}
                          data-connected={runtime.connected ? 'true' : 'false'}
                          role="img"
                          aria-label={t(runtime.connected ? 'connected' : 'disconnected')}
                          title={t(runtime.connected ? 'connected' : 'disconnected')}
                        />
                        <span className={css.toolCount}>{t('toolCount', { count: runtime.toolCount })}</span>
                        {config.editable ? (
                          <button
                            className={css.iconButton}
                            type="button"
                            aria-expanded={open}
                            aria-controls={detailsId}
                            aria-label={t('editServer', { name })}
                            onClick={() => {
                              if (open) closeEditor()
                              else beginEdit(config.entryId, config.config)
                            }}
                          >
                            <IconEditOutline16 aria-hidden="true" />
                          </button>
                        ) : null}
                        <button
                          className={css.iconButton}
                          type="button"
                          aria-label={t('removeServer', { name })}
                          onClick={() => { void confirmRemove(config.entryId, name) }}
                        >
                          <IconTrashOutline16 aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                    {!config.editable ? (
                      <p className={css.readOnlyReason}>
                        {t(config.readOnlyReason === 'dynamic-config' ? 'dynamicConfig' : 'invalidConfig')}
                      </p>
                    ) : null}
                    {openEditor === null ? null : (
                      <ServerEditor
                        id={detailsId}
                        draft={openEditor.draft}
                        dirty={dirty}
                        saving={saving}
                        error={mutationError}
                        t={t}
                        onChange={patchDraft}
                        onSave={() => { void save() }}
                        onCancel={closeEditor}
                      />
                    )}
                  </li>
                )
              })}
            </ul>
          ) : null}
          <button className={css.addButton} type="button" onClick={beginAdd}>
            <IconPlusOutline16 aria-hidden="true" />
            {t('addServer')}
          </button>
          {editor !== null && editor.draft.entryId === undefined ? (
            <ServerEditor
              id={`${detailsPrefix}-new`}
              draft={editor.draft}
              dirty={dirty}
              saving={saving}
              error={mutationError}
              t={t}
              onChange={patchDraft}
              onSave={() => { void save() }}
              onCancel={closeEditor}
            />
          ) : null}
          {mutationError !== null && editor === null ? <p className={css.error} role="alert">{mutationError}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

/** Literal MCP config editor. */
function ServerEditor({
  id, draft, dirty, saving, error, t, onChange, onSave, onCancel,
}: {
  readonly id: string
  readonly draft: Draft
  readonly dirty: boolean
  readonly saving: boolean
  readonly error: string | null
  readonly t: McpServersSettingsTabProps['t']
  readonly onChange: (patch: Partial<Draft>) => void
  readonly onSave: () => void
  readonly onCancel: () => void
}): ReactNode {
  return (
    <div className={css.editor} id={id}>
      <label className={css.field}>
        <span>{t('serverName')}</span>
        <input value={draft.serverName} aria-label={t('serverName')} onChange={(event) => { onChange({ serverName: event.currentTarget.value }) }} />
        <small>{t('serverNameHint')}</small>
      </label>
      <label className={css.field}>
        <span>{t('transport')}</span>
        <select value={draft.transport} aria-label={t('transport')} onChange={(event) => { onChange({ transport: event.currentTarget.value as Draft['transport'] }) }}>
          <option value="stdio">{t('transportStdio')}</option>
          <option value="streamable-http">{t('transportHttp')}</option>
        </select>
      </label>
      {draft.transport === 'stdio' ? (
        <>
          <label className={css.field}>
            <span>{t('command')}</span>
            <input value={draft.command} aria-label={t('command')} onChange={(event) => { onChange({ command: event.currentTarget.value }) }} />
            <small>{t('commandHint')}</small>
          </label>
          <label className={css.field}>
            <span>{t('args')}</span>
            <textarea rows={3} value={draft.argsText} aria-label={t('args')} onChange={(event) => { onChange({ argsText: event.currentTarget.value }) }} />
            <small>{t('argsHint')}</small>
          </label>
          <label className={css.field}>
            <span>{t('cwd')}</span>
            <input value={draft.cwd} aria-label={t('cwd')} onChange={(event) => { onChange({ cwd: event.currentTarget.value }) }} />
          </label>
          <KeyValueEditor label={t('env')} addLabel={t('envAdd')} keyLabel={t('envKey')} valueLabel={t('envValue')} removeLabel={t('removePair')} values={draft.env} onChange={(env) => { onChange({ env }) }} />
        </>
      ) : (
        <>
          <label className={css.field}>
            <span>{t('url')}</span>
            <input value={draft.url} aria-label={t('url')} onChange={(event) => { onChange({ url: event.currentTarget.value }) }} />
            <small>{t('urlHint')}</small>
          </label>
          <KeyValueEditor label={t('headers')} addLabel={t('headerAdd')} keyLabel={t('headerKey')} valueLabel={t('headerValue')} removeLabel={t('removePair')} values={draft.headers} onChange={(headers) => { onChange({ headers }) }} />
        </>
      )}
      <label className={css.field}>
        <span>{t('toolCallTimeoutMs')}</span>
        <input type="number" min={1} value={draft.toolCallTimeoutMs} aria-label={t('toolCallTimeoutMs')} onChange={(event) => { onChange({ toolCallTimeoutMs: Number(event.currentTarget.value) }) }} />
      </label>
      <label className={css.checkboxField}>
        <input type="checkbox" checked={draft.reconnect.enabled} onChange={(event) => { onChange({ reconnect: { ...draft.reconnect, enabled: event.currentTarget.checked } }) }} />
        <span>{t('reconnect')}</span>
      </label>
      {draft.reconnect.enabled ? (
        <div className={css.reconnectFields}>
          <label className={css.field}>
            <span>{t('reconnectInitialDelayMs')}</span>
            <input type="number" min={1} value={draft.reconnect.initialDelayMs} aria-label={t('reconnectInitialDelayMs')} onChange={(event) => { onChange({ reconnect: { ...draft.reconnect, initialDelayMs: Number(event.currentTarget.value) } }) }} />
          </label>
          <label className={css.field}>
            <span>{t('reconnectMaxDelayMs')}</span>
            <input type="number" min={1} value={draft.reconnect.maxDelayMs} aria-label={t('reconnectMaxDelayMs')} onChange={(event) => { onChange({ reconnect: { ...draft.reconnect, maxDelayMs: Number(event.currentTarget.value) } }) }} />
          </label>
          <label className={css.field}>
            <span>{t('reconnectMaxAttempts')}</span>
            <input type="number" min={1} step={1} value={draft.reconnect.maxAttempts} aria-label={t('reconnectMaxAttempts')} onChange={(event) => { onChange({ reconnect: { ...draft.reconnect, maxAttempts: Number(event.currentTarget.value) } }) }} />
          </label>
        </div>
      ) : null}
      <label className={css.checkboxField}>
        <input type="checkbox" checked={draft.failOnStartupError} onChange={(event) => { onChange({ failOnStartupError: event.currentTarget.checked }) }} />
        <span>{t('failOnStartupError')}</span>
      </label>
      {error === null ? null : <p className={css.error} role="alert">{error}</p>}
      <div className={css.actions}>
        <button className={css.primaryButton} type="button" disabled={saving || !dirty || !complete(draft)} onClick={onSave}>{t('save')}</button>
        <button className={css.secondaryButton} type="button" disabled={saving} onClick={onCancel}>{t('cancel')}</button>
      </div>
    </div>
  )
}

/** Record<string,string> editor used by environment variables and HTTP headers. */
function KeyValueEditor({
  label, addLabel, keyLabel, valueLabel, removeLabel, values, onChange,
}: {
  readonly label: string
  readonly addLabel: string
  readonly keyLabel: string
  readonly valueLabel: string
  readonly removeLabel: string
  readonly values: Record<string, string>
  readonly onChange: (next: Record<string, string>) => void
}): ReactNode {
  const entries = Object.entries(values)
  const replace = (index: number, key: string, value: string): void => {
    onChange(Object.fromEntries(entries.map((entry, entryIndex) => {
      return entryIndex === index ? [key, value] : entry
    })))
  }
  return (
    <fieldset className={css.keyValues}>
      <legend>{label}</legend>
      {entries.map(([key, value], index) => (
        <div className={css.keyValueRow} key={`${index}:${key}`}>
          <input value={key} aria-label={keyLabel} onChange={(event) => { replace(index, event.currentTarget.value, value) }} />
          <input value={value} aria-label={valueLabel} onChange={(event) => { replace(index, key, event.currentTarget.value) }} />
          <button className={css.iconButton} type="button" aria-label={removeLabel} onClick={() => {
            onChange(Object.fromEntries(entries.filter(([entryKey]) => entryKey !== key)))
          }}><IconTrashOutline16 aria-hidden="true" /></button>
        </div>
      ))}
      <button className={css.textButton} type="button" onClick={() => { onChange({ ...values, '': '' }) }}>
        <IconPlusOutline16 aria-hidden="true" />{addLabel}
      </button>
    </fieldset>
  )
}
