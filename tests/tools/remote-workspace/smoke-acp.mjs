import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

const [cwd, program, ...args] = process.argv.slice(2)
if (!cwd || !program) {
  throw new Error('Usage: node smoke-acp.mjs <remote worktree> <ssh executable> [args...]')
}
const child = spawn(program, args, { stdio: ['pipe', 'pipe', 'ignore'] })
const pending = new Map()
const lines = createInterface({ input: child.stdout })
let id = 0
let reply = ''
const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
lines.on('line', (line) => {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  if (message.method === 'session/update') {
    const update = message.params.update
    if (update.sessionUpdate === 'agent_message_chunk' && update.content.type === 'text') {
      reply += update.content.text
    }
  } else if (message.method && message.id !== undefined) {
    send({ id: message.id, error: { code: -32601, message: 'Fixture client has no tools.' } })
  } else {
    pending.get(message.id)?.(message)
  }
})
function request(method, params) {
  const requestId = ++id
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId)
      reject(new Error(`${method} timed out`))
    }, 30_000)
    pending.set(requestId, (response) => {
      clearTimeout(timer)
      pending.delete(requestId)
      if (response.error) {
        reject(new Error(`${method} refused with ACP code ${response.error.code}`))
      } else {
        resolve(response.result)
      }
    })
    send({ id: requestId, method, params })
  })
}
try {
  const info = await request('initialize', { protocolVersion: 1, clientCapabilities: {} })
  if (info.protocolVersion !== 1) {
    throw new Error('Expected ACP version 1.')
  }
  const { sessionId } = await request('session/new', { cwd, mcpServers: [] })
  for (const prompt of ['Verify the isolated worktree.', 'Follow up in the same session.']) {
    reply = ''
    const result = await request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: prompt }]
    })
    if (result.stopReason !== 'end_turn' || !reply.includes('mini-model-ok')) {
      throw new Error('The remote ACP harness did not return the model fixture result.')
    }
  }
  console.log(`PASS: ACP v1 session ${sessionId} returned two Mini model fixture replies.`)
} finally {
  child.stdin.end()
  child.kill()
}
