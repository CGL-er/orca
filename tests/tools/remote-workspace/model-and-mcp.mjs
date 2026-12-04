import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'

const [port] = process.argv.slice(2)
const model = 'remote-fixture'
const probe = {
  name: 'probe',
  description: 'Verify the test MCP is served on Mini.',
  inputSchema: { type: 'object', properties: {} }
}

createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/mcp') {
    res.writeHead(405).end()
    return
  }
  const chunks = []
  for await (const chunk of req) {
    chunks.push(chunk)
  }
  const data = JSON.parse(Buffer.concat(chunks))
  const json = (payload) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload))
  }
  if (req.headers.authorization !== 'Bearer mini-fixture-secret') {
    return res.writeHead(401).end()
  }
  if (req.url === '/mcp') {
    if (data.id === undefined) {
      return res.writeHead(202).end()
    }
    let result = {}
    if (data.method === 'initialize') {
      result = {
        protocolVersion: data.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'mini-fixture', version: '1' }
      }
    } else if (data.method === 'tools/list') {
      result = { tools: [probe] }
    } else if (data.method === 'tools/call') {
      result = { content: [{ type: 'text', text: 'mini-mcp-ok' }] }
    }
    console.log('mcp', data.method)
    return json({ jsonrpc: '2.0', id: data.id, result })
  }
  if (req.url !== '/v1/chat/completions' || data.model !== model) {
    return res.writeHead(404).end()
  }
  console.log('model', req.url, data.model)
  const id = `chatcmpl-${randomUUID()}`
  if (!data.stream) {
    return json({ id, choices: [{ message: { role: 'assistant', content: 'mini-model-ok' } }] })
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const [delta, finish_reason] of [
    [{ role: 'assistant' }, null],
    [{ content: 'mini-model-ok' }, null],
    [{}, 'stop']
  ]) {
    res.write(
      `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`
    )
  }
  res.end('data: [DONE]\n\n')
}).listen(Number(port), '127.0.0.1')
