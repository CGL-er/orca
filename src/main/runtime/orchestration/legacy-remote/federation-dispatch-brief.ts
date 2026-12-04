import type { FederationAttachStartInput } from '../../../../shared/rpc-contract/orchestration/orchestration-federation-start-params'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { createWorkerBriefWriteGuard } from '../../terminal/wait/launched-agent-write-guard'
import { sendAgentTurn } from '../turn-delivery/send-agent-turn'
import { buildDispatchPreamble } from '../workers/launch/worker-dispatch-preamble'

export async function sendFederatedWorkerBrief({
  runtime,
  params,
  terminalHandle,
  agent,
  configuredGuard,
  requestId
}: {
  runtime: OrcaRuntimeService
  params: FederationAttachStartInput
  terminalHandle: string
  agent?: string
  configuredGuard?: (ptyId: string) => Promise<void>
  requestId: string
}) {
  // A shell back at its prompt also reads as ready, so the brief needs the agent found in front.
  const briefGuard = createWorkerBriefWriteGuard(runtime, agent, !params.terminal)
  return sendAgentTurn({
    kind: 'terminal',
    runtime,
    handle: terminalHandle,
    beforeWrite: configuredGuard ?? briefGuard?.beforeWrite,
    turn: {
      purpose: 'dispatch-preamble',
      operationId: requestId,
      body: buildDispatchPreamble({
        taskId: params.taskId,
        dispatchId: params.dispatchId,
        taskSpec: params.taskSpec,
        coordinatorHandle: 'Run home (relayed by Orca)',
        workerHandle: terminalHandle,
        devMode: params.devMode,
        // Enforce the execution host's nesting cap using its own setting.
        canDispatchSubWorkers: (params.depth ?? 1) < runtime.getNestedWorkerMaxDepth(),
        subWorkersInOwnRun: true,
        ...runtime.getTerminalOrchestrationCliTarget(terminalHandle)
      })
    }
  }).finally(() => briefGuard?.dispose())
}
