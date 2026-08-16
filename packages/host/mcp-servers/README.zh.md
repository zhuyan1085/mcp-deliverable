# @deepseek-ai/dsh-host-mcp-servers

[English](README.md) | 中文

由 Host 管理当前 profile 的 `cordis.patch.yml` 中的 MCP server 行。`McpServersGateway` 发布直接 Remote：`mcpServers/list`、`mcpServers/upsert` 与 `mcpServers/removeServer`。产品启动器会在 Loader 树挂载前提供当前 profile patch 路径；嵌入场景与测试也可以显式设置 `patchFile`。

`list` 返回每个 `@deepseek-ai/dsh-mcp-client` insert 行及其准确的 Loader 条目 id，并附带调用当下的运行时投影。当至少一个工具已注册到该行的 `mcp__<serverName>__` namespace 下时，该行被视为已连接。Fiber 阶段、有效启用状态与工具数量都是诊断快照，不是持久连接历史。

通过 schema 校验的字面 stdio 与 Streamable HTTP 配置可以编辑。即使 `serverName` 改名，编辑也会保留准确的 Loader 条目 id。包含 `!!js` 的配置或无法通过当前 `dsh-mcp-client` schema 的配置仍然可见且可删除，但只能只读展示；原始表达式节点不会进入 Remote 结果。重复 server 名称、过期条目 id 与冲突的 Loader id 都会失败且不会修改文件。

修改操作会跨进程锁住完整的读取—修改—写入事务，并通过仅属主可访问权限的原子替换提交。现有 profile patch watcher 会把提交后的行应用到实时 Loader 树，因此 MCP 工具可以在不重启 Web 进程的情况下出现或消失。

## 模型体验

本包通过它修改的 `dsh-mcp-client` 配置行间接影响模型；这些配置行的工具 schema 与结果可以进入后续模型请求。

#### KV Cache 影响

profile HMR 应用 MCP 配置变化后，后续模型请求中的工具 schema 前缀可能变化。本包不添加独立提示词内容。

## 已知限制与暂缓事项

- **只配置，不安装** —— server 行指定的命令或包必须已经安装，并且能由 Host 解析。
- **字面凭据对浏览器可读** —— 字面的 `env` 与 `headers` 字段会返回给受信 Host 的设置客户端以供编辑。环境来源的秘密应使用 profile 自有的 `!!js` 表达式；这类配置在表单中有意保持只读。
- **结构化 YAML 写入** —— 修改会保留无关 patch 条目与表达式值，但 YAML 序列化不会保留注释、引号和手工排版。
- **快照式运行状态** —— `connected` 只表示读取时至少注册了一个带限定名的工具，不是传输健康探针或失败日志。
