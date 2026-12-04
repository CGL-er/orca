export const FEDERATED_WORKER_COMMAND_RUNTIME_CAPABILITY = 'orchestration.worker-command.v1'

export function isFederatedWorkerCommand(selector: string | undefined): boolean {
  return selector?.startsWith('command:') === true
}
