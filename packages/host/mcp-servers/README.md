# @deepseek-ai/dsh-host-mcp-servers

English | [中文](README.zh.md)

Host-owned management of MCP server rows in the active profile's `cordis.patch.yml`. `McpServersGateway` publishes the direct Remotes `mcpServers/list`, `mcpServers/upsert`, and `mcpServers/removeServer`. The product launcher provides the active profile patch path before the Loader tree mounts; embeddings and tests may set `patchFile` explicitly.

`list` returns each `@deepseek-ai/dsh-mcp-client` insert row with its exact Loader entry id and a point-in-time runtime projection. A row is connected when at least one tool is currently registered under its `mcp__<serverName>__` namespace. Fiber phase, effective enablement, and tool count are diagnostic snapshots rather than a durable connection history.

Literal schema-valid stdio and Streamable HTTP configurations are editable. An edit retains the exact Loader entry id, including when `serverName` changes. A configuration containing `!!js`, or one that fails the current `dsh-mcp-client` schema, remains visible and removable but is read-only; raw expression nodes never enter the Remote result. Duplicate server names, stale entry ids, and conflicting Loader ids fail without modifying the file.

Mutations lock the complete read-modify-write transaction across processes and commit through an atomic replacement with owner-only file permissions. The existing profile patch watcher applies the committed rows to the live Loader tree, so MCP tools can appear or disappear without restarting the Web process.

## Model Experience

Indirectly, through the `dsh-mcp-client` rows it mutates, whose tool schemas and results can enter later model requests.

#### KV Cache effect

An MCP configuration change can alter the tool-schema prefix of later model requests after profile HMR applies it. This package adds no independent prompt content.

## Known Limitations and Deferred Work

- **Configuration, not installation** — a command or package named by a server row must already be installed and resolvable on the Host.
- **Literal credentials are browser-readable** — literal `env` and `headers` fields are returned to the trusted-host Settings client for editing. Use profile-owned `!!js` expressions for environment-sourced secrets; those configurations are intentionally read-only in the form.
- **Structural YAML writes** — mutations preserve unrelated patch entries and expression values, but comments, quoting, and hand formatting are not preserved by YAML serialization.
- **Snapshot runtime state** — `connected` means at least one qualified tool is registered at read time; it is not a transport health probe or failure log.
