import type { OrcaRuntimeService } from '../../../../../orca-runtime'
import type { AgentLaunchModeReceipt as WorkerStartModeReceipt } from '../../../../../../../shared/agent-launch/contracts/agent-launch-intent'
import { resolveAgentWorkspaceBinding } from '../../../../../agent-session/launch/agent-workspace-binding'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'
import { parseRoutableExecutionHostId } from '../../../../../../../shared/execution-host/execution-host'

export async function prepareRemoteWorkerWorkspace(
  runtime: OrcaRuntimeService,
  existingWorktree: string,
  workspaceServer: string | undefined,
  originalBinding: { hostId: string; peerFingerprint: string; instanceId: string } | undefined,
  resolveLocal: () => Promise<{ id: string; repoId: string } | undefined>
) {
  const remoteWorkspace = workspaceServer
    ? await resolveAgentWorkspaceBinding({
        runtime,
        worktree: existingWorktree,
        workspaceServer: workspaceServer
      })
    : undefined
  const remoteHost = remoteWorkspace && parseRoutableExecutionHostId(remoteWorkspace.workspaceHost)
  const expectedRemoteBinding =
    remoteWorkspace &&
    remoteHost?.kind === 'runtime' &&
    'peerFingerprint' in remoteWorkspace &&
    remoteWorkspace.peerFingerprint &&
    'instanceId' in remoteWorkspace &&
    remoteWorkspace.instanceId
      ? {
          hostId: remoteHost.id,
          peerFingerprint: remoteWorkspace.peerFingerprint,
          instanceId: remoteWorkspace.instanceId
        }
      : undefined
  if (remoteWorkspace && !expectedRemoteBinding) {
    throw new OrchestrationError(
      'agent_unconfigured',
      'Remote workspace identity is incomplete. No effects were applied.',
      { effectsApplied: false }
    )
  }
  if (
    originalBinding &&
    (!expectedRemoteBinding ||
      originalBinding.hostId !== expectedRemoteBinding.hostId ||
      originalBinding.peerFingerprint !== expectedRemoteBinding.peerFingerprint ||
      originalBinding.instanceId !== expectedRemoteBinding.instanceId)
  ) {
    throw new OrchestrationError(
      'worker_workspace_gone',
      'The remote workspace changed; no follow-up was sent.',
      { effectsApplied: false }
    )
  }
  const resolvedWorktree = remoteWorkspace
    ? { id: remoteWorkspace.worktreeId, repoId: remoteWorkspace.repoId }
    : await resolveLocal()
  return { resolvedWorktree, expectedRemoteBinding }
}

export async function remoteWorkerMode(
  runtime: OrcaRuntimeService,
  worktree: string,
  workspaceServer: string
): Promise<WorkerStartModeReceipt> {
  const support = await runtime.getStructuredAgentSessionCreateSupport(worktree, 'codex', {
    workspaceServer
  })
  if (!support.supported) {
    throw new OrchestrationError(
      'agent_unconfigured',
      'Codex cannot start a local chat for this remote workspace. No effects were applied.',
      { effectsApplied: false }
    )
  }
  return {
    mode: 'structured',
    preferred: 'structured',
    reason: 'requested',
    detail: 'a local Codex chat bound to a remote workspace'
  }
}
