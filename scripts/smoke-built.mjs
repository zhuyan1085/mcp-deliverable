import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const host = await import('../lib/index.js')
const remote = await import('../lib/remote.js')

if (host.default.Config !== host.Config) {
  throw new Error('Host Config schema is not attached to the default plugin class')
}
if (remote.TYPERT_REMOTE.package !== '@deepseek-ai/dsh-host-mcp-servers') {
  throw new Error('Remote contribution package id is incorrect')
}
if (remote.TYPERT.invocations.length !== 3) {
  throw new Error('Host Typert contribution must expose three MCP methods')
}

let loaded
vm.runInNewContext(await readFile(new URL('../lib/client.js', import.meta.url), 'utf8'), {
  window: { __ModuleLoader__: { load(value) { loaded = value } } },
})
if (loaded?.id !== '@deepseek-ai/dsh-host-mcp-servers' || typeof loaded.factory !== 'function') {
  throw new Error('Browser artifact did not register the package module')
}

console.log('Host, Typert, and browser artifacts load successfully.')
