import type { AgentSessionExecutionLocation } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { parseRoutableExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { getPreferredPairingOffer } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { resolveEnvironment } from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { getProfileUserDataPath } from '../../../orca-profiles/profile-storage-paths'
import { resolveManagedTunnelBinding } from '../../../managed-server/lifecycle/orcad-managed-tunnel-active'
import {
  getSshConnectionManager,
  getSshTargetRegistryStore
} from '../../../ssh/targets/ssh-target-registry'
import { detectRemoteHostPlatform } from '../../../ssh/remote-host/ssh-remote-platform-detection'
import { fingerprintOrchestrationPeer } from '../../../runtime/orchestration/federation/environment-transport'
import { resolveAgentWorkspaceBinding } from '../../../runtime/agent-session/launch/agent-workspace-binding'
import { startCodexSshExecutor } from './codex-ssh-executor'
import { remoteWorkspaceWorkerCanReport } from '../../../runtime/orchestration/workers/lifecycle/remote-workspace-worker-completion-authority'
import type { OrcaRuntimeService } from '../../../runtime/orca-runtime'

export async function prepareCodexRemoteWorkspace(
  runtime: Parameters<typeof resolveAgentWorkspaceBinding>[0]['runtime'] &
    Pick<OrcaRuntimeService, 'getOrchestrationDb'>,
  location: AgentSessionExecutionLocation,
  sessionId: string
) {
  const saved = location.workspaceBinding
  const host = saved && parseRoutableExecutionHostId(saved.hostId)
  if (!saved || host?.kind !== 'runtime') {
    throw new Error('Remote workspace binding is invalid')
  }
  const expected = {
    peerFingerprint: saved.peerFingerprint,
    instanceId: saved.instanceId,
    worktreeId: location.workspaceId
  }
  const resolve = () =>
    resolveAgentWorkspaceBinding({
      runtime,
      workspaceServer: host.environmentId,
      worktree: `id:${location.workspaceId}`,
      expected
    })
  const workspace = await resolve()
  const environment = await resolveEnvironment(getProfileUserDataPath(), host.environmentId)
  if (
    fingerprintOrchestrationPeer(getPreferredPairingOffer(environment).publicKeyB64) !==
    saved.peerFingerprint
  ) {
    throw new Error('workspace_peer_changed')
  }
  const target = resolveManagedTunnelBinding(environment, {
    getConnectionManager: getSshConnectionManager,
    getTargetStore: getSshTargetRegistryStore
  })
  const connection = await target.connectionManager.connect(target.target)
  const platform = await detectRemoteHostPlatform(connection)
  if (!platform) {
    throw new Error('Remote workspace platform could not be determined')
  }
  const executor = await startCodexSshExecutor(connection, platform)
  try {
    const checked = await resolve()
    if (checked.path !== workspace.path) {
      throw new Error('workspace_instance_changed')
    }
    const current = await resolveEnvironment(getProfileUserDataPath(), host.environmentId)
    const rebound = resolveManagedTunnelBinding(current, {
      getConnectionManager: getSshConnectionManager,
      getTargetStore: getSshTargetRegistryStore
    })
    if (
      current.pairingRevision !== environment.pairingRevision ||
      rebound.target.id !== target.target.id ||
      rebound.target.generation !== target.target.generation
    ) {
      throw new Error('workspace_peer_changed')
    }
    return {
      environmentId: `orca-${sessionId}`,
      execServerUrl: executor.url,
      authBearerToken: executor.token,
      cwd: checked.path,
      disconnected: executor.disconnected,
      authorizeWorkerCompletion: (taskId: string, dispatchId: string) =>
        remoteWorkspaceWorkerCanReport(
          runtime.getOrchestrationDb(),
          sessionId,
          location,
          taskId,
          dispatchId
        ),
      close: executor.close
    }
  } catch (error) {
    await executor.close()
    throw error
  }
}
