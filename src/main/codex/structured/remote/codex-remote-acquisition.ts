import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type {
  CodexSession,
  CodexStructuredLaunch,
  CodexStructuredSessionAdapterDeps
} from '../session-lifecycle/codex-structured-session-state'

export async function prepareCodexAcquisitionRemoteWorkspace(
  input: StructuredAgentSessionAcquireInput,
  deps: CodexStructuredSessionAdapterDeps
) {
  if (!input.launch?.location.workspaceBinding) {
    return undefined
  }
  if (!deps.prepareRemoteWorkspace) {
    throw new Error('Remote workspace execution is unavailable')
  }
  return deps.prepareRemoteWorkspace(input.launch.location, input.identity.sessionId)
}

export function releaseCodexAcquisitionRemoteWorkspace(
  lease: Awaited<ReturnType<typeof prepareCodexAcquisitionRemoteWorkspace>>,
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
