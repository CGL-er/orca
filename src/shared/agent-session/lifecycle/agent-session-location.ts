import {
  canonicalExecutionHostId,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../execution-host/execution-host'

export type AgentSessionWorkspaceKind = 'git-worktree' | 'folder'

export type AgentSessionExecutionLocation = {
  executionHostId: ExecutionHostId
  wslDistro: string | null
  workspaceId: string
  workspaceKind: AgentSessionWorkspaceKind
  workspaceBinding?: { hostId: `runtime:${string}`; peerFingerprint: string; instanceId: string }
}

export function agentSessionScopeKey(location: AgentSessionExecutionLocation): string {
  const base = [location.executionHostId, location.wslDistro ?? '', location.workspaceId].join(
    '\u0000'
  )
  const binding = location.workspaceBinding
  return binding
    ? `${base}\u0000${JSON.stringify([binding.hostId, binding.peerFingerprint, binding.instanceId])}`
    : base
}

export function agentSessionExecutionLocationsEqual(
  left: AgentSessionExecutionLocation,
  right: AgentSessionExecutionLocation
): boolean {
  return (
    agentSessionScopeKey(left) === agentSessionScopeKey(right) &&
    left.workspaceKind === right.workspaceKind
  )
}

const bounded = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 512

export function isAgentSessionExecutionLocation(
  value: unknown
): value is AgentSessionExecutionLocation {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const location = value as Partial<AgentSessionExecutionLocation>
  const binding = location.workspaceBinding
  return (
    bounded(location.executionHostId) &&
    (location.wslDistro === null || bounded(location.wslDistro)) &&
    bounded(location.workspaceId) &&
    (location.workspaceKind === 'git-worktree' || location.workspaceKind === 'folder') &&
    (binding === undefined ||
      (binding !== null &&
        typeof binding === 'object' &&
        location.executionHostId === 'local' &&
        location.wslDistro === null &&
        parseRoutableExecutionHostId(binding.hostId)?.kind === 'runtime' &&
        canonicalExecutionHostId(binding.hostId) === binding.hostId &&
        bounded(binding.peerFingerprint) &&
        bounded(binding.instanceId)))
  )
}
