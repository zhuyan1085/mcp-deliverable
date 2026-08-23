# @deepseek-ai/dsh-client-ui-settings-mcp

[English](README.md) | 中文

Web 设置 → 插件下的本地化 **MCP 服务器**标签页。浏览器插件通过 API Gateway 挂载自己生成的 MCP Remote；基础 Remote 组装已提供该 namespace 时则直接复用，并通过 `ctx.slots.inject()` 贡献一项 `settings.plugins.tab`。标签页挂载前不会读取任何配置。

该标签页为每个由 profile 持有的 MCP 行列出准确的 Loader 条目 id、传输类型、当前连接信号与已注册工具数。它支持新增 stdio 或 Streamable HTTP server、编辑字面且有效配置的全部字段、刷新运行状态，以及在确认后删除准确的目标行。改名编辑会保留原条目 id，修改错误会持续显示在编辑器旁。

动态 `!!js` 配置与无效配置会标为只读。它们的原始值不在浏览器 payload 中，因此标签页只提供删除，不提供可能丢失数据的表单编辑。编辑器支持参数、环境值、工作目录、header、调用超时、启动失败策略与完整的重连策略；编辑现有行时会保留全部字段。

## 模型体验

该标签页通过它修改的 profile 配置行间接影响模型；profile HMR 应用 patch 后，后续模型请求可用的 MCP 工具可能随之改变。

#### KV Cache 影响

UI 自身没有影响。MCP 工具目录变化可能使后续提供方请求中的工具 schema 部分失效。

## 已知限制与暂缓事项

- **不安装包** —— 表单只存储命令、URL 与连接策略，不会下载 MCP server，也不会校验 npm 包名。
- **没有秘密专用输入框** —— 字面环境值与 header 值是普通可编辑文本。环境来源的秘密应写成 profile 中的 `!!js` 表达式；这类配置在本标签页中保持只读。
- **没有推送式状态订阅** —— 修改响应与“刷新”按钮提供调用当下的状态；传输重连不会单独更新已打开的标签页。
