import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { serve } from '../../../../remote-workspace/service-broker.mjs'
import { mcpServerWorkspaceKeyOf } from '../../../../shared/mcp-servers/mcp-servers'
import {
  WORKER_MINI_SERVICES_NAME,
  WORKER_MINI_SERVICES_RUNTIME_CAPABILITY
} from '../../../../shared/orchestration/workers/worker-mini-services'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { botOfSession } from '../../../bots/bot-session-tabs'
import { mcpServerForLaunch } from '../../../mcp-servers/mcp-host-list-launch'
import { mcpServerConnection } from '../../../mcp-servers/mcp-server-connection'
import { resolveAgentCustomProvider } from '../../../native-chat/agent-model-catalog/agent-custom-provider-models'
import { getProfileUserDataPath } from '../../../orca-profiles/profile-storage-paths'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { sessionCallerOf } from '../addressing/orchestration-caller-identity'
import type { OrchestrationWorkerServer } from '../federation/environment-transport'
import { OrchestrationError } from '../orchestration-error'
import type { FederatedWorkerStartRequest } from './federated-worker-start-request'

const Profiles = lazyZodSchema(() => {
  const port = z.number().int().min(1024).max(65535)
  return z.strictObject({
    port,
    profiles: z.record(
      z.string().regex(WORKER_MINI_SERVICES_NAME),
      z.strictObject({
        botId: z.string().min(1),
        environmentId: z.string().min(1),
        peerFingerprint: z.string().min(1),
        remotePort: port,
        command: z.string().regex(WORKER_MINI_SERVICES_NAME),
        harness: z.enum(['opencode', 'pi']),
        model: z.string().min(1).max(256),
        mcp: z.array(z.string().regex(/^[A-Za-z0-9_-]{8,64}$/)).max(32),
        ttlMinutes: z.number().int().min(1).max(120).default(60)
      })
    )
  })
})

const brokers = new Map<number, ReturnType<typeof serve>>()

async function brokerAt(port: number) {
  let listening = brokers.get(port)
  if (!listening) {
    listening = serve({ port, grants: [] })
    brokers.set(port, listening)
  }
  try {
    const broker = await listening
    broker.unref()
    return broker
  } catch {
    if (brokers.get(port) === listening) {
      brokers.delete(port)
    }
    throw new OrchestrationError('agent_unconfigured', 'The Mini service port could not be opened.')
  }
}

async function readProfiles() {
  try {
    const source = await readFile(
      join(getProfileUserDataPath(), 'worker-mini-services.json'),
      'utf8'
    )
    return Profiles.parse(JSON.parse(source))
  } catch {
    throw new OrchestrationError(
      'agent_unconfigured',
      'Configure the Mini service profile in worker-mini-services.json on the Bot host.'
    )
  }
}

export async function prepareFederatedMiniServices(
  { params, runtime, callerSession, db }: FederatedWorkerStartRequest,
  server: OrchestrationWorkerServer,
  capabilities: readonly string[] | undefined
) {
  const name = params.miniServices
  if (!name) {
    return undefined
  }
  if (!capabilities?.includes(WORKER_MINI_SERVICES_RUNTIME_CAPABILITY)) {
    throw new OrchestrationError(
      'capability_unsupported',
      'The worker host does not support Mini services connections.'
    )
  }
  const worktreeId = params.worktree!.slice('id:'.length)
  const sessionId = sessionCallerOf(callerSession)?.sessionId
  const { port, profiles } = await readProfiles()
  const profile = Object.hasOwn(profiles, name) ? profiles[name] : undefined
  if (
    !sessionId ||
    !profile ||
    !runtime.bots.enabled() ||
    botOfSession(runtime.bots, sessionId)?.id !== profile.botId ||
    server.environmentId !== profile.environmentId ||
    server.peerFingerprint !== profile.peerFingerprint ||
    params.agent !== `command:${profile.command}`
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      'The Mini service profile is unavailable for this Bot, pairing, or worker command.'
    )
  }
  const model = () =>
    resolveAgentCustomProvider(
      profile.model,
      runtime.readWorkerCustomProviders(),
      profile.harness,
      profile.harness
    )
  const selected = model()
  const api = selected?.provider.api
  if (
    !selected ||
    (api !== 'openai-completions' && api !== 'openai-responses') ||
    !process.env[selected.provider.envKey]?.trim()
  ) {
    throw new OrchestrationError(
      'agent_unconfigured',
      'The Mini service profile requires a saved OpenAI-compatible model with its credential configured on Mini.'
    )
  }
  const mcp = await miniMcpRoutes(runtime, profile, sessionId, worktreeId)
  const broker = await brokerAt(port)

  return (dispatchId: string) => {
    const token = randomBytes(32).toString('hex')
    const revoke = broker.grant(
      {
        tokenSha256: createHash('sha256').update(token).digest('hex'),
        expires: new Date(Date.now() + profile.ttlMinutes * 60_000).toISOString(),
        provider: {
          api,
          model: selected.selection.modelId,
          baseUrl: selected.provider.baseUrl,
          envKey: selected.provider.envKey
        }
      },
      {
        mcp,
        authorize: () =>
          (async () => {
            const state = db.getWorkerDispatch(dispatchId)?.state
            if (state !== 'starting' && state !== 'ready' && state !== 'start_unknown') {
              return false
            }
            const current = await runtime.resolveOrchestrationWorkerServer(server.environmentId)
            const approved = await readProfiles()
            return (
              current.peerFingerprint === server.peerFingerprint &&
              current.pairingRevision === server.pairingRevision &&
              runtime.bots.enabled() &&
              botOfSession(runtime.bots, sessionId)?.id === profile.botId &&
              approved.port === port &&
              JSON.stringify(approved.profiles[name]) === JSON.stringify(profile) &&
              model() !== undefined
            )
          })().catch(() => false)
      }
    )
    return { connection: { port: profile.remotePort, token }, revoke }
  }
}

async function miniMcpRoutes(
  runtime: OrcaRuntimeService,
  profile: { harness: 'opencode' | 'pi'; mcp: string[] },
  sessionId: string,
  worktreeId: string
) {
  const workspace = { key: mcpServerWorkspaceKeyOf(worktreeId) }
  const workspaceServer = (id: string) => mcpServerForLaunch(id, profile.harness, workspace)
  const connect = (id: string) =>
    mcpServerConnection(runtime, {
      id,
      agent: profile.harness,
      workspaceId: worktreeId,
      callerSessionId: sessionId
    })
  const routes = new Map<
    string,
    () => Promise<{ url: string; headers: Record<string, string> } | null>
  >()
  for (const id of new Set(profile.mcp)) {
    const server = await workspaceServer(id)
    const reject = () =>
      new OrchestrationError(
        'invalid_argument',
        'A selected MCP server is unavailable for this Bot, harness, or remote workspace.'
      )
    if (!server || !('url' in server) || routes.has(server.name)) {
      throw reject()
    }
    const connection = await connect(id)
    if (!connection.on || !('url' in connection)) {
      throw reject()
    }
    routes.set(server.name, async () => {
      const current = await workspaceServer(id)
      if (JSON.stringify(current) !== JSON.stringify(server)) {
        return null
      }
      const next = await connect(id).catch(() => null)
      return next?.on && 'url' in next ? { url: next.url, headers: next.headers } : null
    })
  }
  return Object.fromEntries(routes)
}
