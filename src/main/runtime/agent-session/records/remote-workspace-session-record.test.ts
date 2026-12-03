// @orca-isolated-worker -- The fixture owns its temporary SQL worker.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  agentSessionExecutionLocationsEqual,
  isPersistedAgentSessionRecord
} from '../../../../shared/agent-session/lifecycle/agent-session-record'
import {
  closeTestAgentSessionDatabase,
  openTestAgentSessionRecordStore
} from './agent-session-record-store-test-harness'

it('persists the remote workspace identity separately from the local agent host', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orca-remote-session-'))
  try {
    const store = await openTestAgentSessionRecordStore(directory)
    const location = {
      executionHostId: 'local' as const,
      wslDistro: null,
      workspaceId: 'repo::/remote/worktree',
      workspaceKind: 'git-worktree' as const,
      workspaceBinding: {
        hostId: 'runtime:gpu' as const,
        peerFingerprint: 'peer',
        instanceId: 'instance'
      }
    }
    await store.reserveOwner({
      sessionId: 'session-remote',
      location,
      provider: 'codex',
      accountHome: { variable: 'CODEX_HOME', path: '/local/codex' },
      expectedFence: null,
      spawnToken: 'token',
      claimKeyId: 'key',
      handoffOperationId: null,
      probe: { outcome: 'indeterminate', reason: 'no owner' },
      operation: {
        callerKey: 'client-1',
        operationId: '1800000000000-00000000000000000000000000000001',
        fingerprint: 'fp-1'
      },
      now: 1_800_000_000_000
    })
    await closeTestAgentSessionDatabase(directory)
    const reopened = await openTestAgentSessionRecordStore(directory)
    const record = reopened.getRecord('session-remote')
    expect(record?.schemaVersion).toBe(3)
    expect(record?.location).toEqual(location)
    expect(
      agentSessionExecutionLocationsEqual(location, {
        ...location,
        workspaceBinding: { ...location.workspaceBinding, peerFingerprint: 'other' }
      })
    ).toBe(false)
    expect(isPersistedAgentSessionRecord({ ...record, schemaVersion: 2 })).toBe(false)
  } finally {
    await closeTestAgentSessionDatabase(directory)
    await rm(directory, { recursive: true, force: true })
  }
})
