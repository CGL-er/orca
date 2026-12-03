import type { OrcaRuntimeService } from '../../orca-runtime'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import * as z from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'

const remoteWorkspace = lazyZodSchema(() =>
  z.object({
    worktree: z.object({
      id: z.string().min(1),
      repoId: z.string().min(1),
      path: z.string().min(1),
      instanceId: z.string().min(1),
      hostId: z.literal('local')
    })
  })
)

export async function resolveAgentWorkspaceBinding(args: {
  worktree: string
  workspaceServer?: string
  expected?: { peerFingerprint: string; worktreeId: string; instanceId: string }
  runtime: Pick<
    OrcaRuntimeService,
    'showManagedWorktree' | 'resolveOrchestrationWorkerServer' | 'callOrchestrationWorkerServer'
  >
}) {
  if (!args.workspaceServer) {
    if (args.expected) {
      throw new Error('workspace_host_required')
    }
    const worktree = await args.runtime.showManagedWorktree(args.worktree)
    if (worktree.hostId && worktree.hostId !== LOCAL_EXECUTION_HOST_ID) {
      throw new Error('workspace_host_required')
    }
    return {
      agentHost: 'local' as const,
      workspaceHost: LOCAL_EXECUTION_HOST_ID,
      worktreeId: worktree.id,
      repoId: worktree.repoId,
      path: worktree.path
    }
  }
  const server = await args.runtime.resolveOrchestrationWorkerServer(args.workspaceServer)
  if (args.expected && server.peerFingerprint !== args.expected.peerFingerprint) {
    throw new Error('workspace_peer_changed')
  }
  const response = await args.runtime.callOrchestrationWorkerServer(
    server.environmentId,
    'worktree.show',
    { worktree: args.worktree },
    undefined,
    undefined,
    { expectedEnvironmentPairingRevision: server.pairingRevision }
  )
  const { worktree } = remoteWorkspace.parse(response)
  if (
    args.expected &&
    (worktree.id !== args.expected.worktreeId || worktree.instanceId !== args.expected.instanceId)
  ) {
    throw new Error('workspace_instance_changed')
  }
  return {
    agentHost: 'local' as const,
    workspaceHost: toRuntimeExecutionHostId(server.environmentId),
    worktreeId: worktree.id,
    repoId: worktree.repoId,
    instanceId: worktree.instanceId,
    path: worktree.path,
    peerFingerprint: server.peerFingerprint
  }
}
