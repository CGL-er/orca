import { afterEach, expect, it, vi } from 'vitest'
import '../db/contract-constants'
import '../db/messages/mailbox-routing-page'
import '../db/dispatch-row-writer'
import '../db/attempt-outcome-projection'
import {
  ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_RUNTIME_CAPABILITY
} from '../../../../shared/orchestration/orchestration-runtime-capabilities'
import { WorkerStartParams } from '../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import {
  createWorkerReleaseFixture,
  isStartReceipt
} from '../../rpc/methods/orchestration/worker/release/worker-release.test-fixture'
import { startFederatedWorker } from './federated-worker-start'

afterEach(() => vi.restoreAllMocks())

it('records the checked item on the home dispatch for a paired worker', async () => {
  const { db, runtime, activeRunId } = createWorkerReleaseFixture()
  try {
    vi.spyOn(runtime, 'resolveOrchestrationWorkerServer').mockResolvedValue({
      environmentId: 'env_peer',
      name: 'peer',
      peerFingerprint: 'fingerprint',
      pairingRevision: 1
    })
    vi.spyOn(runtime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockImplementation(
      async (_id, method, payload) => {
        if (method === 'status.get') {
          return {
            capabilities: [
              ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
              ORCHESTRATION_FEDERATION_RUNTIME_CAPABILITY
            ]
          }
        }
        if (typeof payload !== 'object' || payload === null || !('dispatchId' in payload)) {
          throw new Error('missing dispatch')
        }
        return {
          dispatchId: payload.dispatchId,
          state: 'ready',
          runtimeEpoch: 'peer-epoch',
          worktreeId: 'remote',
          terminalHandle: 'term_remote'
        }
      }
    )
    const receipt = await startFederatedWorker({
      runtime,
      db,
      bindRunId: () => activeRunId,
      taskDeps: undefined,
      params: WorkerStartParams.parse({
        spec: 'work',
        from: 'term_coord',
        on: 'peer',
        worktree: 'id:remote',
        agent: 'codex',
        origin: 'bot-item:item-uid'
      }),
      orchestrationMutation: {
        callerFingerprint: 'caller',
        requestId: 'item-request',
        method: 'orchestration.workerStart',
        payloadHash: 'hash'
      }
    })
    if (!isStartReceipt(receipt)) {
      throw new Error('expected start receipt')
    }
    expect(receipt.state).toBe('ready')
    expect(db.getDispatchContextById(receipt.dispatchId)?.origin_ref).toBe('bot-item:item-uid')
  } finally {
    db.close()
  }
})
