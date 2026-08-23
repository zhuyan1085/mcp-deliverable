# @deepseek-ai/dsh-client-ui-settings-mcp

English | [中文](README.zh.md)

Localized **MCP servers** tab under Web Settings → Plugins. The browser plugin mounts its generated MCP Remote through the API Gateway, reuses an existing namespace when the base Remote assembly already provides it, and contributes one `settings.plugins.tab` entry through `ctx.slots.inject()`. It reads no configuration until the tab mounts.

The tab lists the exact Loader entry id, transport, current connection signal, and registered tool count for every profile-owned MCP row. It supports adding stdio or Streamable HTTP servers, editing every field of a literal valid configuration, refreshing runtime state, and deleting an exact row after confirmation. Rename edits retain the original entry id, and mutation errors remain visible beside the editor.

Dynamic `!!js` and invalid configurations are identified as read-only. Their raw values are not present in the browser payload, so the tab offers deletion but no lossy form edit. The editor supports arguments, environment values, working directory, headers, call timeout, startup-failure policy, and the complete reconnect policy; every field is retained when an existing row is edited.

## Model Experience

Indirectly, through the profile rows it mutates, which can change the MCP tools available to later model requests after profile HMR applies the patch.

#### KV Cache effect

The UI itself has none. A changed MCP tool catalog can invalidate the tool-schema portion of a later provider request.

## Known Limitations and Deferred Work

- **No package installation** — the form stores a command, URL, and connection policy; it does not download an MCP server or verify an npm package name.
- **No secret-specific input** — literal environment and header values are ordinary editable text. Environment-backed secrets belong in `!!js` profile expressions, which remain read-only in this tab.
- **No pushed status subscription** — the mutation response and Refresh button provide point-in-time state; transport reconnects do not independently update an open tab.
