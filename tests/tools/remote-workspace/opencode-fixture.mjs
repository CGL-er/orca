import { resolve } from 'node:path'

const [executable, ...argv] = process.argv.slice(2)
const env = process.env
const model = env.ORCA_WORKER_MODEL
const urls = JSON.parse(env.ORCA_WORKER_MCP_URLS)
if (env.ORCA_WORKER_MODEL_API !== 'openai-completions') {
  throw new Error('This OpenCode 1.x fixture uses Chat Completions.')
}
const config = {
  autoupdate: false,
  model: `mini/${model}`,
  enabled_providers: ['mini'],
  provider: {
    mini: {
      npm: '@ai-sdk/openai-compatible',
      name: 'Mini',
      options: {
        baseURL: env.ORCA_WORKER_OPENAI_BASE_URL,
        apiKey: '{env:ORCA_WORKER_API_KEY}'
      },
      models: { [model]: { name: model, limit: { context: 16_384, output: 4096 } } }
    }
  },
  mcp: Object.fromEntries(
    Object.entries(urls).map(([name, url]) => [
      name,
      {
        type: 'remote',
        url,
        enabled: true,
        oauth: false,
        headers: { authorization: 'Bearer {env:ORCA_WORKER_API_KEY}' }
      }
    ])
  )
}

process.execve(resolve(executable), [executable, ...argv], {
  ...env,
  OPENCODE_DISABLE_AUTOUPDATE: 'true',
  OPENCODE_DISABLE_PROJECT_CONFIG: 'true',
  OPENCODE_CONFIG_CONTENT: JSON.stringify(config)
})
