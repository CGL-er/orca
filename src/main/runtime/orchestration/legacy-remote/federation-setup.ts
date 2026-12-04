import type { RuntimeTerminalCreate } from '../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import { waitForConfiguredWorker } from './federated-command-worker'
import { waitForWorkerAgentReady } from '../../terminal/wait/launched-agent-composer-readiness'
import { agentStartupBlockedMessage } from '../../terminal/wait/agent-startup-blocked-message'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { OrchestrationDb } from '../db/orchestration-db'
import {
  applyWaitForSetupOutcome,
  type WorkerSetupReceipt
} from '../../rpc/methods/orchestration/worker/start/placement/worker-placement-topology'
import { isFederationResidualEffect, type FederationEffect } from './federation-effects'

type FederationSetupStageArgs = {
  db: OrchestrationDb
  dispatchId: string
  worktreeId: string
  terminalHandle: string
  setup: WorkerSetupReceipt
  effects: FederationEffect[]
}

function recordStage(args: FederationSetupStageArgs, stage: string): void {
  args.db.recordRemoteAttachmentStage({
    dispatchId: args.dispatchId,
    stage,
    worktreeId: args.worktreeId,
    terminalHandle: args.terminalHandle,
    setupState: args.setup.state,
    effects: args.effects,
    residualResources: args.effects.filter(isFederationResidualEffect)
  })
}

function persistFederatedReadinessStage(args: FederationSetupStageArgs): void {
  recordStage(args, 'terminal_readying')
}

function persistFederatedSetupSpawnFailure(args: FederationSetupStageArgs): boolean {
  if (args.setup.startupPolicy !== 'wait-for-setup' || args.setup.state !== 'spawn_failed') {
    return false
  }
  recordStage(args, 'setup_start')
  return true
}

function persistFederatedSetupWaitOutcome(
  args: FederationSetupStageArgs & { wait: { satisfied: boolean; status: string } }
): void {
  applyWaitForSetupOutcome(args.setup, args.effects, args.wait)
  if (args.setup.startupPolicy === 'wait-for-setup') {
    recordStage(args, args.setup.state === 'failed' ? 'setup_failed' : 'setup_settled')
  }
}

export function monitorFederatedSetup(
  args: FederationSetupStageArgs & { runtime: OrcaRuntimeService }
): void {
  const setupTerminal = args.effects.find(
    (effect) => effect.kind === 'terminal' && effect.role === 'setup' && effect.id
  )
  if (
    !setupTerminal?.id ||
    args.setup.startupPolicy !== 'start-immediately' ||
    args.setup.state !== 'running'
  ) {
    return
  }
  void args.runtime
    .waitForSetupTerminalCompletion(setupTerminal.id)
    .then((completion) => {
      const setupState = completion.exitCode === 0 ? 'succeeded' : 'failed'
      const effects = args.effects.map((effect) =>
        effect.kind === 'setup' ? { ...effect, state: setupState } : effect
      )
      const evidence = args.db.updateRemoteAttachmentSetupEvidence({
        dispatchId: args.dispatchId,
        setupState,
        effects
      })
      // Why: home reads setup_state through worker-show; a relayed success mail only wakes its coordinator.
      if (!evidence.changed || setupState === 'succeeded') {
        return
      }
      args.db.enqueueFederationRelay({
        dispatchId: args.dispatchId,
        direction: 'to_home',
        kind: 'status',
        payload: JSON.stringify({
          from: `dispatch:${args.dispatchId}`,
          subject: `Setup failed for worker ${args.dispatchId}`,
          body: '',
          type: 'status',
          priority: 'high',
          threadId: null,
          payload: JSON.stringify({
            dispatchId: args.dispatchId,
            setupState,
            terminalHandle: setupTerminal.id
          })
        })
      })
    })
    .catch(() => undefined)
}

export async function waitForFederatedWorkerReady(
  args: FederationSetupStageArgs & {
    runtime: OrcaRuntimeService
    readyMarker?: string
    terminalCreation?: RuntimeTerminalCreate
    agent?: Parameters<typeof waitForWorkerAgentReady>[2]['agent']
    reusesTerminal: boolean
    timeoutMs: number
    onStage: (stage: 'setup_start' | 'agent_readiness' | 'setup_wait') => void
  }
) {
  if (persistFederatedSetupSpawnFailure(args)) {
    args.onStage('setup_start')
    throw new Error('Setup terminal failed to start before the gated agent launch.')
  }
  persistFederatedReadinessStage(args)
  args.onStage('agent_readiness')
  const { runtime, terminalHandle, terminalCreation, timeoutMs } = args
  if (args.readyMarker) {
    if (!terminalCreation) {
      throw new Error('The configured worker did not start a terminal.')
    }
    return waitForConfiguredWorker(runtime, terminalCreation, args.readyMarker, timeoutMs)
  }
  const wait = await waitForWorkerAgentReady(runtime, terminalHandle, {
    agent: args.agent,
    reusesTerminal: args.reusesTerminal,
    creation: terminalCreation,
    timeoutMs
  })
  persistFederatedSetupWaitOutcome({ ...args, wait })
  if (!wait.satisfied) {
    if (args.setup.state === 'failed') {
      args.onStage('setup_wait')
    }
    throw new Error(
      wait.blockedReason
        ? await agentStartupBlockedMessage(runtime, terminalHandle, wait.blockedReason)
        : `Agent did not become ready (${wait.status}).`
    )
  }
  return undefined
}
