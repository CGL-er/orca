import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { build } from 'esbuild'

const [command, version, ...prefixArgs] = process.argv.slice(2)
assert.ok(
  command && version,
  'Pass an OpenCode executable, its version, and any launcher prefix arguments'
)
const root = await mkdtemp(join(tmpdir(), 'orca-opencode-providers-'))
const requests = []
const reply = 'Orca loopback fixture response'
const children = new Set()
const server = createServer(async (req, res) => {
  let body = ''
  for await (const part of req) {
    body += part
  }
  const payload = JSON.parse(body)
  const path = new URL(req.url, 'http://localhost').pathname
  requests.push({
    path,
    key: req.headers['x-api-key'] ?? req.headers.authorization,
    model: payload.model
  })
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const event = (type, fields) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`)
  if (path.endsWith('/responses')) {
    const part = { type: 'output_text', text: reply, annotations: [] }
    const item = {
      id: 'msg_fixture',
      type: 'message',
      role: 'assistant',
      status: 'in_progress',
      content: []
    }
    const response = {
      id: 'resp_fixture',
      object: 'response',
      model: payload.model,
      created_at: 1,
      status: 'in_progress',
      output: [],
      error: null
    }
    event('response.created', { response })
    event('response.output_item.added', { item, output_index: 0 })
    event('response.content_part.added', {
      output_index: 0,
      content_index: 0,
      item_id: item.id,
      part: { ...part, text: '' }
    })
    event('response.output_text.delta', {
      output_index: 0,
      content_index: 0,
      item_id: item.id,
      delta: reply
    })
    event('response.output_text.done', {
      output_index: 0,
      content_index: 0,
      item_id: item.id,
      text: reply
    })
    event('response.content_part.done', {
      output_index: 0,
      content_index: 0,
      item_id: item.id,
      part
    })
    const done = { ...item, content: [part], status: 'completed' }
    event('response.output_item.done', { item: done, output_index: 0 })
    event('response.completed', {
      response: {
        ...response,
        status: 'completed',
        output: [done],
        usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 }
      }
    })
  } else if (path.endsWith('/messages')) {
    event('message_start', {
      message: {
        id: 'msg_fixture',
        type: 'message',
        role: 'assistant',
        model: payload.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 0 }
      }
    })
    event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    event('content_block_delta', { index: 0, delta: { type: 'text_delta', text: reply } })
    event('content_block_stop', { index: 0 })
    event('message_delta', {
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 2 }
    })
    event('message_stop', {})
  } else {
    const chunk = {
      id: 'chat_fixture',
      object: 'chat.completion.chunk',
      created: 1,
      model: payload.model
    }
    for (const choice of [
      { index: 0, delta: { role: 'assistant', content: reply }, finish_reason: null },
      { index: 0, delta: {}, finish_reason: 'stop' }
    ]) {
      res.write(`data: ${JSON.stringify({ ...chunk, choices: [choice] })}\n\n`)
    }
    res.write('data: [DONE]\n\n')
  }
  res.end()
})

async function start(cwd, env) {
  const child = spawn(command, [...prefixArgs, 'acp'], {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  children.add(child)
  child.once('exit', () => children.delete(child))
  child.stdin.on('error', () => {})
  let stderr = ''
  child.stderr.on('data', (chunk) => (stderr = (stderr + chunk).slice(-4000)))
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  let id = 0
  const rpc = async (method, params) => {
    const current = ++id
    const notifications = []
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: current, method, params })}\n`)
    for (;;) {
      const line = await lines.next()
      assert.ok(!line.done, `OpenCode exited during ${method}. ${stderr}`)
      const message = JSON.parse(line.value)
      if (message.id === current) {
        assert.ok(!message.error, JSON.stringify(message.error))
        return { result: message.result, notifications }
      }
      notifications.push(message)
    }
  }
  const { result } = await rpc('initialize', { protocolVersion: 1, clientCapabilities: {} })
  assert.equal(result.agentInfo.version, version)
  return {
    rpc,
    async stop() {
      child.kill()
      await once(child, 'exit')
    }
  }
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const baseURL = `http://127.0.0.1:${server.address().port}`
  const entryPoint = join(root, 'code.mjs')
  await build({
    stdin: {
      contents: `
        export { prepareOpenCodeCustomProvider } from './src/main/opencode/model-launch/opencode-custom-provider.ts'
        export { customAgentModels } from './src/main/native-chat/agent-model-catalog/agent-custom-provider-models.ts'
        export { assertAcpCustomProviderModel } from './src/main/acp/options/acp-custom-provider-model.ts'
        export { AcpStructuredOptions } from './src/main/acp/options/acp-structured-options.ts'
      `,
      resolveDir: process.cwd()
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: entryPoint
  })
  const {
    prepareOpenCodeCustomProvider,
    customAgentModels,
    AcpStructuredOptions,
    assertAcpCustomProviderModel
  } = await import(entryPoint)
  const cwd = join(root, 'workspace')
  await mkdir(cwd)
  const legacy = version.startsWith('1.')
  const defaultProvider = {
    name: 'Fixture default',
    env: ['FIXTURE_DEFAULT_KEY'],
    models: { 'default-model': { name: 'Default' } },
    ...(legacy
      ? { npm: '@ai-sdk/openai-compatible', options: { baseURL: `${baseURL}/default/v1` } }
      : {
          package: '@opencode/ai/providers/openai-compatible',
          settings: { baseURL: `${baseURL}/default/v1` }
        })
  }
  const defaultModel = 'fixture-default/default-model'
  const config = {
    [legacy ? 'provider' : 'providers']: { 'fixture-default': defaultProvider },
    enabled_providers: ['fixture-default'],
    model: defaultModel,
    small_model: defaultModel
  }
  const env = {
    PATH: process.env.PATH,
    SYSTEMROOT: process.env.SYSTEMROOT,
    HOME: root,
    USERPROFILE: root,
    XDG_DATA_HOME: join(root, 'data'),
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_CACHE_HOME: join(root, 'cache'),
    XDG_STATE_HOME: join(root, 'state'),
    OPENCODE_DISABLE_MODELS_FETCH: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
    FIXTURE_DEFAULT_KEY: 'fixture-default',
    FIXTURE_CUSTOM_KEY: 'fixture-custom'
  }
  const open = async (child, model, binding, sessionId) => {
    const { result } = await child.rpc(sessionId ? 'session/load' : 'session/new', {
      cwd,
      mcpServers: [],
      ...(sessionId ? { sessionId } : {})
    })
    const options = new AcpStructuredOptions({}, binding)
    options.adoptSession(result, sessionId ? 'loaded' : 'new')
    assertAcpCustomProviderModel(options)
    assert.equal(options.reported().model, model)
    return sessionId ?? result.sessionId
  }
  const prompt = async (child, sessionId, marker) => {
    const { result, notifications } = await child.rpc('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: marker }]
    })
    assert.equal(result.stopReason, 'end_turn')
    assert.match(JSON.stringify(notifications), new RegExp(reply))
  }

  for (const [api, route] of [
    ['openai-completions', 'chat/completions'],
    ['openai-responses', 'responses'],
    ['anthropic-messages', 'messages']
  ]) {
    const provider = {
      id: 'fixture',
      harness: 'opencode',
      api,
      name: 'Fixture custom',
      baseUrl: `${baseURL}/custom/v1`,
      envKey: 'FIXTURE_CUSTOM_KEY',
      models: ['family/custom-model']
    }
    const [row] = customAgentModels('opencode', [provider])
    const input = { model: row.id, providers: [provider], version, env }
    assert.throws(
      () => prepareOpenCodeCustomProvider({ ...input, env: {} }),
      /needs environment variable/
    )
    assert.throws(
      () =>
        prepareOpenCodeCustomProvider({
          ...input,
          providers: [{ ...provider, baseUrl: `${baseURL}/changed` }]
        }),
      /changed or was removed/
    )
    const custom = prepareOpenCodeCustomProvider(input)
    assert.ok(!custom.env.OPENCODE_CONFIG_CONTENT.includes('"fixture-custom"'))
    const baseline = await start(cwd, env)
    const selected = await start(cwd, { ...env, ...custom.env })
    const [defaultSession, customSession] = await Promise.all([
      open(baseline, defaultModel),
      open(selected, row.id, custom.binding)
    ])
    await Promise.all([
      prompt(baseline, defaultSession, 'Reply briefly to the default fixture.'),
      prompt(selected, customSession, 'Reply briefly to the custom fixture.')
    ])
    await selected.stop()
    const resumed = await start(cwd, { ...env, ...custom.env })
    await open(resumed, row.id, custom.binding, customSession)
    await prompt(resumed, customSession, 'Reply briefly to the resumed fixture.')
    await Promise.all([baseline.stop(), resumed.stop()])
    const own = requests.splice(0)
    const expected = {
      path: `/custom/v1/${route}`,
      key: api === 'anthropic-messages' ? 'fixture-custom' : 'Bearer fixture-custom',
      model: 'family/custom-model'
    }
    const selectedRequests = own.filter(({ path }) => path.startsWith('/custom/'))
    assert.ok(selectedRequests.length >= 2, JSON.stringify(own))
    for (const request of own) {
      assert.deepEqual(
        request,
        request.path.startsWith('/custom/')
          ? expected
          : {
              path: '/default/v1/chat/completions',
              key: 'Bearer fixture-default',
              model: 'default-model'
            }
      )
    }
    assert.ok(
      own.some(({ path }) => path.startsWith('/default/')),
      JSON.stringify(own)
    )
    console.log(
      version,
      api,
      'new, concurrent default and custom, and resumed turns passed',
      JSON.stringify(own)
    )
  }
} finally {
  await Promise.all(
    [...children].map(async (child) => {
      child.kill()
      await once(child, 'exit')
    })
  )
  server.close()
  await rm(root, { recursive: true, force: true })
}
