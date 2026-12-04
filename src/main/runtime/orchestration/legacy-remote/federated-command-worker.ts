import type { FederationAttachStartInput } from '../../../../shared/rpc-contract/orchestration/orchestration-federation-start-params'
import { isFederatedWorkerCommand } from '../../../../shared/orchestration/workers/federated-worker-command'
import type { FederationEffect } from './federation-effects'
import { readFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { getProfileUserDataPath } from '../../../orca-profiles/profile-storage-paths'
import { quotePosixShell } from '../../../../shared/shell/launch/shell-argument-quoting'
import type { RuntimeTerminalCreate } from '../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationError } from '../orchestration-error'

const CommandProfiles = lazyZodSchema(() =>
  z.record(
    z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
    z.strictObject({
      argv: z
        .array(
          z
            .string()
            .max(8192)
            .refine((arg) => !arg.includes('\0'))
        )
        .min(1)
        .max(64),
      ready: z.string().min(1).max(256),
      miniServices: z.literal(true).optional()
    })
  )
)

export async function resolveFederatedCommandWorker(
  params: FederationAttachStartInput,
  createsWorktree: boolean
) {
  if (!params.agent || !isFederatedWorkerCommand(params.agent)) {
    return undefined
  }
  if (
    createsWorktree ||
    params.terminal ||
    params.model ||
    params.effort ||
    !params.worktree.startsWith('id:')
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      'A configured remote worker needs an exact existing worktree.'
    )
  }
  if (process.platform === 'win32') {
    throw new OrchestrationError(
      'capability_unsupported',
      'Configured workers require a POSIX host.'
    )
  }
  if (!['bash', 'zsh', 'sh', 'dash', 'ksh'].includes(process.env.SHELL?.split('/').at(-1) ?? '')) {
    throw new OrchestrationError(
      'capability_unsupported',
      'Configured workers require a POSIX-compatible login shell.'
    )
  }
  const profileName = params.agent.slice('command:'.length)
  const path = join(getProfileUserDataPath(), 'worker-commands.json')
  const source = await readFile(path, 'utf8').catch(() => undefined)
  const profiles = source === undefined ? {} : CommandProfiles.parse(JSON.parse(source))
  const profile = Object.hasOwn(profiles, profileName) ? profiles[profileName] : undefined
  if (!profile?.argv[0] || !isAbsolute(profile.argv[0])) {
    throw new OrchestrationError(
      'agent_unconfigured',
      'Set this worker command and an absolute executable in worker-commands.json on the selected host.'
    )
  }
  return {
    command: `exec ${profile.argv.map(quotePosixShell).join(' ')}`,
    ready: profile.ready,
    miniServices: profile.miniServices === true
  }
}

export async function launchFederatedCommandWorker(
  runtime: Pick<OrcaRuntimeService, 'createTerminal'>,
  worktreeId: string,
  taskId: string,
  configured: { command: string; miniServices: boolean },
  connection: FederationAttachStartInput['miniConnection'],
  effects: FederationEffect[]
) {
  const terminalCreation = await runtime.createTerminal(`id:${worktreeId}`, {
    command: configured.command,
    env: connection
      ? {
          ORCA_WORKER_API_KEY: connection.token,
          ORCA_WORKER_RELAY_PORT: String(connection.port)
        }
      : {},
    title: `worker-${taskId}`,
    presentation: 'background'
  })
  const terminalHandle = terminalCreation.handle
  effects.push({ kind: 'terminal', role: 'agent', action: 'created', id: terminalHandle })
  return { terminalHandle, terminalCreation }
}

export function configuredWorkerInputGuard(
  runtime: Pick<
    OrcaRuntimeService,
    'getPtyLivenessVerdict' | 'getTerminalPtyIdForHandle' | 'getTerminalProcessIncarnation'
  >,
  creation: RuntimeTerminalCreate
) {
  return (ptyId: string) => {
    const verdict = runtime.getPtyLivenessVerdict(ptyId)
    if (
      creation.ptyId !== ptyId ||
      runtime.getTerminalPtyIdForHandle(creation.handle) !== ptyId ||
      verdict?.status === 'exited' ||
      runtime.getTerminalProcessIncarnation(creation.handle) !==
        `${ptyId}:${creation.incarnationId}`
    ) {
      throw new Error('The configured worker process changed before input could be sent.')
    }
  }
}

export async function waitForConfiguredWorker(
  runtime: Pick<
    OrcaRuntimeService,
    | 'subscribeToTerminalData'
    | 'readRecentTerminalOutput'
    | 'waitForTerminal'
    | 'getPtyLivenessVerdict'
    | 'getTerminalPtyIdForHandle'
    | 'getTerminalProcessIncarnation'
  >,
  creation: RuntimeTerminalCreate,
  marker: string,
  timeoutMs: number
) {
  const ptyId = creation.ptyId
  if (!ptyId || !creation.incarnationId || creation.isReattach) {
    throw new Error('The configured worker did not start a fresh PTY.')
  }
  const assertCurrent = configuredWorkerInputGuard(runtime, creation)
  const controller = new AbortController()
  let unsubscribe = () => {}
  try {
    const ready = new Promise<void>((resolve) => {
      let carry = ''
      const read = (data: string) => {
        const window = carry + data
        if (window.includes(marker)) {
          resolve()
        }
        carry = window.slice(-marker.length)
      }
      unsubscribe = runtime.subscribeToTerminalData(ptyId, read)
      read(runtime.readRecentTerminalOutput(ptyId) ?? '')
    })
    await Promise.race([
      ready,
      runtime
        .waitForTerminal(creation.handle, {
          condition: 'exit',
          signal: controller.signal,
          timeoutMs
        })
        .then((result) => {
          throw new Error(
            result.satisfied
              ? 'The configured worker exited before printing its readiness marker.'
              : 'The configured worker did not print its readiness marker within the startup budget.'
          )
        })
    ])
    assertCurrent(ptyId)
    return async (currentPtyId: string) => assertCurrent(currentPtyId)
  } finally {
    unsubscribe()
    controller.abort()
  }
}
