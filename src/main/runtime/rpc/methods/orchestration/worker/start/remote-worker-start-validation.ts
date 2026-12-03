import { OrchestrationError } from '../../../../../orchestration/orchestration-error'

export function assertRemoteWorkerStart(params: {
  workspaceServer?: string
  on?: string
  terminal?: string
  worktree?: string
  agent?: string
}): void {
  if (
    params.workspaceServer &&
    (params.on ||
      params.terminal ||
      !params.worktree ||
      ['current', 'new-child', 'new-top-level'].includes(params.worktree) ||
      params.agent !== 'codex')
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      '--workspace-on requires --agent codex and an exact existing --worktree, without --on or --terminal. No effects were applied.',
      { effectsApplied: false }
    )
  }
}
