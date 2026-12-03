import { expect, it } from 'vitest'
import {
  deserializeAgentStatusSubject,
  parseAgentStatusSubject,
  serializeAgentStatusSubject
} from './agent-status-subject'

it('round-trips a remote workspace without aliasing a local status subject', () => {
  const local = {
    kind: 'structured-session',
    executionHostId: 'local',
    wslDistro: null,
    workspaceId: 'repo::/same',
    workspaceKind: 'git-worktree',
    sessionId: 'test-session'
  }
  const remote = {
    ...local,
    workspaceBinding: { hostId: 'runtime:gpu', peerFingerprint: 'peer', instanceId: 'instance' }
  }
  const localSubject = parseAgentStatusSubject(local)!
  const remoteSubject = parseAgentStatusSubject(remote)!
  expect(remoteSubject).toEqual(remote)
  expect(serializeAgentStatusSubject(remoteSubject)).not.toBe(
    serializeAgentStatusSubject(localSubject)
  )
  expect(deserializeAgentStatusSubject(serializeAgentStatusSubject(remoteSubject))).toEqual(remote)
  expect(
    parseAgentStatusSubject({
      ...remote,
      workspaceBinding: { ...remote.workspaceBinding, extra: true }
    })
  ).toBeNull()
})
