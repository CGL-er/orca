import { resolve } from 'node:path'

const [major, executable, ...argv] = process.argv.slice(2)
if (!executable || (major !== 'v1' && major !== 'v2')) {
  throw new Error('Usage: opencode.mjs <v1|v2> <absolute OpenCode executable> [args...]')
}
const env = process.env
const model = env.ORCA_WORKER_MODEL
const urls = JSON.parse(env.ORCA_WORKER_MCP_URLS)
const responses = env.ORCA_WORKER_MODEL_API === 'openai-responses'
if (!responses && env.ORCA_WORKER_MODEL_API !== 'openai-completions') {
  throw new Error('OpenCode needs a supported Mini model protocol.')
}
if (typeof model !== 'string' || /\{(?:env|file):|\$\{/.test(model)) {
  throw new Error('The Mini model ID must be literal.')
}
const field = major === 'v2' ? 'providers' : 'provider'
const options = {
  baseURL: env.ORCA_WORKER_OPENAI_BASE_URL,
  apiKey: '{env:ORCA_WORKER_API_KEY}'
}
const implementation =
  major === 'v2'
    ? {
        package: responses
          ? '@opencode/ai/providers/openai-compatible/responses'
          : '@opencode/ai/providers/openai-compatible',
        settings: options
      }
    : { npm: responses ? '@ai-sdk/openai' : '@ai-sdk/openai-compatible', options }
const config = {
  autoupdate: false,
  model: `mini/${model}`,
  enabled_providers: ['mini'],
  small_model: `mini/${model}`,
  [field]: {
    mini: {
      ...implementation,
      name: 'Mini',
      env: ['ORCA_WORKER_API_KEY'],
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
