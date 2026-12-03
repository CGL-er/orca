import {
  agentSessionExecutionLocationsEqual,
  type AgentSessionExecutionLocation
} from '../../../../../shared/agent-session/lifecycle/agent-session-location'
import {
  readStructuredAgentSessionRecord,
  requireRunningStructuredWorker,
  resolveStructuredWorkerIdentityForSession
} from '../../terminal-authority/structured-sessions/structured-worker-authority'
import type { OrchestrationDb } from '../../db/orchestration-db'

export function remoteWorkspaceWorkerCanReport(
  db: OrchestrationDb,
  sessionId: string,
  location: AgentSessionExecutionLocation,
  taskId: string,
  dispatchId: string
): boolean {
  const record = readStructuredAgentSessionRecord(sessionId)
  const worker = resolveStructuredWorkerIdentityForSession(sessionId, db)
  const dispatch = db.getDispatchContextById(dispatchId)
  return Boolean(
    location.workspaceBinding &&
    record &&
    agentSessionExecutionLocationsEqual(record.location, location) &&
    worker &&
    requireRunningStructuredWorker(worker).sessionId === sessionId &&
    dispatch?.assignee_handle === worker.handle &&
    dispatch.task_id === taskId &&
    db.getWorkerDispatch(dispatchId)?.worktree_id === location.workspaceId
  )
}
