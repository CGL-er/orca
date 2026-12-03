import type { StructuredAgentSessionAcquireInput } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { CodexStructuredSessionAdapterDeps } from '../session-lifecycle/codex-structured-session-state'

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
  return deps.prepareRemoteWorkspace(input.launch.location)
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
