import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type {
  CodexSession,
  CodexStructuredLaunch,
  CodexStructuredSessionAdapterDeps
} from '../session-lifecycle/codex-structured-session-state'
import { startCodexWorkerCompletion } from './codex-worker-completion'

export async function prepareCodexAcquisitionRemoteWorkspace(
  input: StructuredAgentSessionAcquireInput,
  deps: CodexStructuredSessionAdapterDeps,
  launch: CodexStructuredLaunch
) {
  if (!input.launch?.location.workspaceBinding) {
    return undefined
  }
  if (!deps.prepareRemoteWorkspace) {
    throw new Error('Remote workspace execution is unavailable')
  }
  const executor = await deps.prepareRemoteWorkspace(
    input.launch.location,
    input.identity.sessionId
  )
  const commandEnv = launch.commandEnv
  if (!commandEnv?.ORCA_TERMINAL_HANDLE || launch.readOnly) {
    return { ...executor, threadConfig: launch.threadConfig }
  }
  try {
    const completion = await startCodexWorkerCompletion(
      input.identity.sessionId,
      launch.cwd,
      commandEnv,
      executor.authorizeWorkerCompletion
    )
    void executor.disconnected.then(completion.close)
    return {
      ...executor,
      threadConfig: { ...launch.threadConfig, ...completion.threadConfig },
      close: async () => {
        await Promise.all([executor.close(), completion.close()])
      }
    }
  } catch (error) {
    await executor.close()
    throw error
  }
}

export function releaseCodexAcquisitionRemoteWorkspace(
  lease: CodexStructuredLaunch['remoteEnvironment'],
  deps: CodexStructuredSessionAdapterDeps,
  sessionId: string
): void {
  if (lease) {
    void lease.close().catch((error: unknown) =>
      deps.logger?.warn('remote executor cleanup failed', {
        scope: 'remote-executor-cleanup',
        sessionId,
        error
      })
    )
  }
}

export function observeRemoteExecutorDisconnect(
  environment: CodexStructuredLaunch['remoteEnvironment'],
  session: Pick<CodexSession, 'forceCloseUnexpected'>,
  logger: CodexStructuredSessionAdapterDeps['logger'],
  sessionId: string
): void {
  void environment?.disconnected
    .then(() => session.forceCloseUnexpected?.(new Error('Remote Codex executor disconnected')))
    .catch((error: unknown) =>
      logger?.warn('remote executor disconnect teardown failed', {
        scope: 'remote-executor-cleanup',
        sessionId,
        error
      })
    )
}
