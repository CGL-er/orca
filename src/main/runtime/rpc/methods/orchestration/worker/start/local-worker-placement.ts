import { prepareRemoteWorkerWorkspace, remoteWorkerMode } from './remote-worker-workspace'
import { resolveLocalWorkerStartLaunch } from './launch/worker-opencode-model-preflight'
import { resolveDispatchCallerWorktreeId } from '../../orchestration-caller-workspace'
import {
  refuseUnmatchedWorkerSelector,
  workerStartTargetLabel
} from './worker-start-selector-refusal'
import { preflightWorkerAgentOnHost } from './launch/worker-agent-host-preflight'
import { lineageModeForResolvedAgent } from './worker-chat-lineage'
import { resolveExistingWorkerWorkspace } from './placement/folder-worktree-placement'
import { resolveWorkerWorktreeCreationTarget } from './placement/worker-worktree-creation'
import {
  assertExplicitWorkerUsable,
  explicitWorkerWorkspace
} from './placement/explicit-worker-terminal-validation'
import { resolveDispatchAssigneeParty } from '../../../../../orchestration/addressing/orchestration-party'
import { chatAssigneeOf, chatWorkerMode } from '../../chat-assignee-admission'
import type { startLocalWorker } from './local-worker-start'

export async function prepareLocalWorkerPlacement(args: Parameters<typeof startLocalWorker>[0]) {
  const { runtime, db, coordinator, callerSession } = args
  // `--terminal` names a party: a chat by its `/clear` root address, as its Dispatch does.
  const terminal = args.params.terminal && resolveDispatchAssigneeParty(args.params.terminal, db)
  const params = terminal ? { ...args.params, terminal: terminal.address } : args.params
  const chat = terminal ? chatAssigneeOf(terminal) : null
  const requestedWorktree =
    params.worktree ?? (await explicitWorkerWorkspace(runtime, db, terminal))
  const createsWorktree = requestedWorktree === 'new-child' || requestedWorktree === 'new-top-level'
  const creationTargetFor = (callerWorktreeId: string) =>
    resolveWorkerWorktreeCreationTarget({
      runtime,
      requestedWorktree,
      repo: params.repo,
      callerWorktreeId,
      crossStoreParent: params.crossStoreParent
    })
  const coordinatorWorktreeId = await refuseUnmatchedWorkerSelector(
    { flag: '--from', value: params.from },
    () => resolveDispatchCallerWorktreeId(runtime, params.from, callerSession)
  )
  const existingWorktree =
    requestedWorktree === 'current' ? `id:${coordinatorWorktreeId}` : requestedWorktree
  const targetLabel = workerStartTargetLabel({ ...args.params, createsWorktree, requestedWorktree })
  const {
    agent,
    launch,
    warning: retryLaunchWarning
  } = await resolveLocalWorkerStartLaunch({
    params,
    createsWorktree,
    existingWorktree,
    targetLabel,
    runtime,
    resolveTarget: async () =>
      createsWorktree
        ? { repo: (await creationTargetFor(coordinatorWorktreeId)).repoSelector }
        : { worktree: existingWorktree }
  })

  const creationTarget = createsWorktree
    ? await creationTargetFor(coordinatorWorktreeId)
    : undefined
  const { resolvedWorktree: initialWorktree, expectedRemoteBinding } =
    await prepareRemoteWorkerWorkspace(
      runtime,
      existingWorktree,
      params.workspaceServer,
      args.followUp?.expectedRemoteBinding,
      () =>
        refuseUnmatchedWorkerSelector(targetLabel, () =>
          resolveExistingWorkerWorkspace(runtime, creationTarget, existingWorktree)
        )
    )
  const resolvedWorktree = initialWorktree
  await assertExplicitWorkerUsable({
    runtime,
    db,
    terminal,
    from: params.from,
    coordinator,
    resolvedWorktreeId: resolvedWorktree?.id
  })
  const decided = lineageModeForResolvedAgent(runtime, args.mode, { ...args, params, agent })
  const host = { runtime, agent, resolvedWorktree, creationTarget, terminal: params.terminal }
  const mode = params.workspaceServer
    ? await remoteWorkerMode(runtime, existingWorktree, params.workspaceServer)
    : chatWorkerMode(await preflightWorkerAgentOnHost({ ...host, mode: decided }), chat)

  return {
    terminal,
    params,
    chat,
    requestedWorktree,
    createsWorktree,
    agent,
    launch,
    retryLaunchWarning,
    creationTarget,
    initialWorktree,
    expectedRemoteBinding,
    initialMode: mode
  }
}
