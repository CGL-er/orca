import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { removeTempDirs } from '../../../../shared/testing/remove-temp-dirs.test-support'
import { partialRuntimeStore } from '../../construction/test-context/runtime-store-partial-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'
import { mergeWorktreeMetaForWrite } from '../../../persistence/loading-store/worktree-metadata/worktree-meta-write-normalization'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import { resolveAgentWorkspaceBinding } from './agent-workspace-binding'

const roots: string[] = []
afterEach(async () => removeTempDirs(roots.splice(0)))

it('resolves a paired host worktree without searching the agent host catalog', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-remote-binding-')))
  roots.push(root)
  await gitExecFileAsync(['init', '--quiet', root], { cwd: root })
  await gitExecFileAsync(
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--quiet',
      '--allow-empty',
      '-m',
      'base'
    ],
    { cwd: root }
  )
  const repo = { id: 'remote-repo', path: root, displayName: 'remote', badgeColor: '', addedAt: 0 }
  const meta: Record<string, WorktreeMeta> = {}
  const local = new OrcaRuntimeService(partialRuntimeStore({ getRepos: () => [] }))
  const remote = new OrcaRuntimeService(
    partialRuntimeStore({
      getRepos: () => [repo],
      getRepo: (id) => (id === repo.id ? repo : undefined),
      getProjects: () => [],
      getAllWorktreeMeta: () => meta,
      getWorktreeMeta: (id) => meta[id],
      setWorktreeMeta: (target, updates) =>
        (meta[target.id] = mergeWorktreeMetaForWrite(meta[target.id], updates)),
      getAllWorktreeLineage: () => ({}),
      getAllWorkspaceLineage: () => ({})
    })
  )
  const selector = `id:${repo.id}::${root}`
  await expect(local.showManagedWorktree(selector)).rejects.toThrow('selector_not_found')
  const runtime: Pick<
    OrcaRuntimeService,
    'showManagedWorktree' | 'resolveOrchestrationWorkerServer' | 'callOrchestrationWorkerServer'
  > = {
    showManagedWorktree: local.showManagedWorktree.bind(local),
    resolveOrchestrationWorkerServer: async () => ({
      environmentId: 'gpu',
      name: '4gpu',
      peerFingerprint: 'peer',
      pairingRevision: 1
    }),
    callOrchestrationWorkerServer: async (_server, _method, params) => {
      if (
        typeof params !== 'object' ||
        params === null ||
        !('worktree' in params) ||
        typeof params.worktree !== 'string'
      ) {
        throw new Error('bad request')
      }
      return { worktree: await remote.showManagedWorktree(params.worktree) }
    }
  }
  const binding = await resolveAgentWorkspaceBinding({
    worktree: selector,
    workspaceServer: '4gpu',
    runtime
  })
  expect(binding).toMatchObject({
    agentHost: 'local',
    workspaceHost: 'runtime:gpu',
    worktreeId: `${repo.id}::${root}`,
    path: root,
    peerFingerprint: 'peer'
  })
  if (
    !('instanceId' in binding) ||
    !binding.instanceId ||
    !('peerFingerprint' in binding) ||
    !binding.peerFingerprint
  ) {
    throw new Error('missing remote identity')
  }
  const expected = {
    peerFingerprint: binding.peerFingerprint,
    worktreeId: binding.worktreeId,
    instanceId: binding.instanceId
  }
  await expect(
    resolveAgentWorkspaceBinding({ worktree: selector, workspaceServer: '4gpu', expected, runtime })
  ).resolves.toEqual(binding)
  await expect(
    resolveAgentWorkspaceBinding({
      worktree: selector,
      workspaceServer: '4gpu',
      expected: { ...expected, peerFingerprint: 'other' },
      runtime
    })
  ).rejects.toThrow('workspace_peer_changed')
  await expect(
    resolveAgentWorkspaceBinding({
      worktree: selector,
      workspaceServer: '4gpu',
      expected: { ...expected, instanceId: 'other' },
      runtime
    })
  ).rejects.toThrow('workspace_instance_changed')
  await expect(
    resolveAgentWorkspaceBinding({
      worktree: selector,
      workspaceServer: '4gpu',
      runtime: {
        showManagedWorktree: local.showManagedWorktree.bind(local),
        resolveOrchestrationWorkerServer: async () => ({
          environmentId: 'gpu',
          name: '4gpu',
          peerFingerprint: 'peer'
        }),
        callOrchestrationWorkerServer: async () => {
          throw new Error('disconnected')
        }
      }
    })
  ).rejects.toThrow('disconnected')
})
