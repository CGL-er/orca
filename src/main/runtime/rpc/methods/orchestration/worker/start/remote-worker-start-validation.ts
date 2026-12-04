import { isFederatedWorkerCommand } from '../../../../../../../shared/orchestration/workers/federated-worker-command'
import { OrchestrationError } from '../../../../../orchestration/orchestration-error'

export function assertRemoteWorkerStart(params: {
  workspaceServer?: string
  on?: string
  terminal?: string
  worktree?: string
  agent?: string
  origin?: string
  miniServices?: string
  model?: string
  effort?: string
}): void {
  if (
    params.miniServices &&
    (!params.origin ||
      !params.on ||
      !params.worktree?.startsWith('id:') ||
      !isFederatedWorkerCommand(params.agent) ||
      params.terminal ||
      params.model ||
      params.effort)
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      '--mini-services requires --item, --on, an exact --worktree id:..., and --agent command:.... Omit terminal, model, and effort overrides.',
      { effectsApplied: false }
    )
  }
  if (isFederatedWorkerCommand(params.agent) && !params.on) {
    throw new OrchestrationError(
      'invalid_argument',
      'A command: worker requires --on <paired server>.',
      { effectsApplied: false }
    )
  }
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
