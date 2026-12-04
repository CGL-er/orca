import type { AgentSessionExecutionLocation } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { resolveAgentWorkspaceBinding } from '../../agent-session/launch/agent-workspace-binding'
import { parseRoutableExecutionHostId } from '../../../../shared/execution-host/execution-host'

export async function remoteStructuredWorkspace(
  runtime: Parameters<typeof resolveAgentWorkspaceBinding>[0]['runtime'],
  worktree: string,
  server: string
) {
  const binding = await resolveAgentWorkspaceBinding({
    runtime,
    worktree,
    workspaceServer: server
  })
  const host = parseRoutableExecutionHostId(binding.workspaceHost)
  if (
    !('peerFingerprint' in binding) ||
    !binding.peerFingerprint ||
    !('instanceId' in binding) ||
    !binding.instanceId ||
    host?.kind !== 'runtime'
  ) {
    throw new Error('Remote workspace identity is incomplete')
  }
  const location: AgentSessionExecutionLocation = {
    executionHostId: 'local',
    wslDistro: null,
    workspaceId: binding.worktreeId,
    workspaceKind: 'git-worktree',
    workspaceBinding: {
      hostId: host.id,
      peerFingerprint: binding.peerFingerprint,
      instanceId: binding.instanceId
    }
  }
  return { location }
}
