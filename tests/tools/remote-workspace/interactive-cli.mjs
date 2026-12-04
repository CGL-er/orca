import { execFile, spawnSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const cli = process.env.ORCA_CLI_COMMAND || 'orca'

const session = process.pid
let turns = 0
const headers = {
  authorization: `Bearer ${process.env.ORCA_WORKER_API_KEY}`,
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream'
}
const model = process.env.ORCA_WORKER_MODEL
const mcpUrl = JSON.parse(process.env.ORCA_WORKER_MCP_URLS).fixture

async function post(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(3_000)
  })
  if (!response.ok) {
    throw new Error(`Fixture HTTP ${response.status}`)
  }
  return response.json()
}

function git(...args) {
  const result = spawnSync('git', args, { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error('Git fixture command failed.')
  }
  return result.stdout.trim()
}

console.log(`remote fixture ready pid=${session}`)
const stdin = createInterface({ input: process.stdin })
let taskId
let dispatchId
let from
async function act(line) {
  if (line === 'fixture-turn') {
    try {
      const modelReply = await post(`${process.env.ORCA_WORKER_OPENAI_BASE_URL}/chat/completions`, {
        model,
        messages: [{ role: 'user', content: 'fixture' }]
      })
      const tools = await post(mcpUrl, { jsonrpc: '2.0', id: 1, method: 'tools/list' })
      const toolReply = await post(mcpUrl, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: tools.result.tools[0].name, arguments: {} }
      })
      if (
        modelReply.choices[0].message.content !== 'mini-model-ok' ||
        toolReply.result.content[0].text !== 'mini-mcp-ok'
      ) {
        throw new Error('Fixture replies did not match.')
      }
      readFileSync('tracked.txt', 'utf8')
      turns += 1
      appendFileSync('tracked.txt', `turn ${turns} pid ${session}\n`)
      console.log(`fixture-turn-ok ${turns} ${session} ${git('rev-parse', '--show-toplevel')}`)
    } catch {
      console.log('fixture-turn-unavailable')
    }
  } else if (line === 'fixture-commit') {
    git('add', '--', 'tracked.txt')
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-m',
      'remote fixture change'
    )
    console.log(`fixture-commit-ok ${git('rev-parse', 'HEAD')}`)
  } else if (line === 'fixture-report' && taskId && dispatchId && from) {
    const report = spawnSync(
      cli,
      [
        'orchestration',
        'send',
        '--from',
        from,
        '--type',
        'worker_done',
        '--subject',
        'Remote fixture complete',
        '--body',
        'Read and edited the assigned worktree. Ran the Mini fixture model and MCP. Committed the change.',
        '--task-id',
        taskId,
        '--dispatch-id',
        dispatchId,
        '--outcome',
        'succeeded'
      ],
      { encoding: 'utf8' }
    )
    console.log(
      report.status === 0 ? 'fixture-report-ok' : `fixture-report-failed ${report.stderr}`
    )
  }
}

async function waitForFollowUp() {
  try {
    const { stdout } = await exec(cli, [
      'orchestration',
      'check',
      '--terminal',
      from,
      '--wait',
      '--timeout-ms',
      '120000',
      '--json'
    ])
    const result = JSON.parse(stdout).result
    const message = result?.messages?.find((entry) => entry.subject === 'Fixture follow-up')
    if (message?.body === 'fixture-turn-and-report') {
      await act('fixture-turn')
      await act('fixture-commit')
      await act('fixture-report')
    }
  } catch (error) {
    console.log('fixture-mail-unavailable', error.stderr?.trim() || error.code)
  }
}

for await (const input of stdin) {
  const line = input.replaceAll('\u001b[200~', '').replaceAll('\u001b[201~', '').trim()
  const found = line.match(
    /--type worker_done.*--task-id (task_[a-z0-9]+).*--dispatch-id (ctx_[a-z0-9]+)/
  )
  if (found) {
    taskId = found[1]
    dispatchId = found[2]
    from = line.match(/--from (term_[a-z0-9-]+)/)?.[1] ?? process.env.ORCA_TERMINAL_HANDLE
  }
  await act(line)
  if (line === 'fixture-turn' && from && turns === 1) {
    void waitForFollowUp()
  }
}
