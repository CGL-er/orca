import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { runProcess } from '@orca/process-host'
import { z } from 'zod'

export async function startCodexWorkerCompletion(
  sessionId: string,
  cwd: string,
  commandEnv: Readonly<Record<string, string>>,
  authorize: (taskId: string, dispatchId: string) => boolean
) {
  const cli = commandEnv.ORCA_CLI_COMMAND
  if (!cli) {
    throw new Error('The Orca CLI is unavailable for worker completion')
  }
  const path = `/${randomUUID()}`
  let closed = false
  const server = createServer((req, res) => {
    const address = server.address()
    if (
      !address ||
      typeof address === 'string' ||
      req.headers.host !== `127.0.0.1:${address.port}` ||
      req.url !== path
    ) {
      res.writeHead(404).end()
      return
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    const mcp = new McpServer({ name: 'orca-worker', version: '1' })
    mcp.registerTool(
      'worker_done',
      {
        description:
          'Send the completion report for your own Orca Dispatch using its preamble IDs.',
        inputSchema: {
          taskId: z.string().regex(/^task_[a-f0-9]+$/),
          dispatchId: z.string().regex(/^ctx_[a-f0-9]+$/),
          subject: z.string().trim().min(1).max(250),
          body: z.string().trim().min(1).max(16_000),
          outcome: z.enum(['succeeded', 'failed'])
        }
      },
      async ({ taskId, dispatchId, subject, body, outcome }) => {
        if (closed || !authorize(taskId, dispatchId)) {
          return {
            content: [
              { type: 'text', text: 'This Codex session does not own that Task and Dispatch.' }
            ],
            isError: true
          }
        }
        const digest = createHash('sha256')
          .update(`orca-worker-done:${sessionId}:${dispatchId}`)
          .digest('hex')
        const requestId = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`
        const result = await runProcess({
          program: cli,
          cwd,
          env: { ...process.env, ...commandEnv },
          input: body,
          args: [
            'orchestration',
            'send',
            '--environment=local',
            '--type=worker_done',
            `--from=orca_session_id:${sessionId}`,
            `--task-id=${taskId}`,
            `--dispatch-id=${dispatchId}`,
            `--subject=${subject}`,
            '--body-file=-',
            `--outcome=${outcome}`,
            `--retry-request=${requestId}`,
            '--json'
          ],
          maxOutputBytes: 32_000
        })
        return {
          content: [
            { type: 'text', text: result.stdout || result.stderr || 'Orca CLI returned no result.' }
          ],
          isError: result.code !== 0
        }
      }
    )
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    })
    res.once('close', () => void mcp.close().catch(() => {}))
    void mcp
      .connect(transport)
      .then(() => transport.handleRequest(req, res))
      .catch(() => {
        if (!res.headersSent) {
          res.writeHead(500)
        }
        res.end()
      })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    server.close()
    throw new Error('Could not bind the Orca worker completion tool')
  }
  return {
    threadConfig: {
      'mcp_servers.orca_worker.url': `http://127.0.0.1:${address.port}${path}`
    },
    close: async () => {
      closed = true
      server.close()
      server.closeAllConnections()
    }
  }
}
