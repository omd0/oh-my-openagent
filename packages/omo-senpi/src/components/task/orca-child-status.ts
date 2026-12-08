import type { SenpiExtensionAPI } from "../../extension/types"
import type { TaskEngine } from "./engine"
import type { StoreMutation } from "./store-mutation-observer"

type OrcaLifecycle = Pick<NonNullable<SenpiExtensionAPI["events"]>, "emit">

// Orca's managed Pi extension already serializes these events with the lead's
// lifecycle posts. A separate hook request would race and overwrite its roster.
export function createOrcaChildStatus(events: OrcaLifecycle, manager: Pick<TaskEngine["manager"], "list">) {
  let parentId: string | undefined
  const active = new Set<string>()

  function retire(taskId: string): void {
    if (active.delete(taskId)) {
      events.emit("subagent:async-complete", { id: taskId })
    }
  }

  function observe({ taskId, record }: StoreMutation): void {
    if (parentId === undefined) return
    if (
      record?.parent_session_id !== parentId ||
      record.status !== "running" ||
      record.awaiting_input !== undefined
    ) {
      retire(taskId)
      return
    }
    if (active.has(taskId)) return
    active.add(taskId)
    events.emit("subagent:async-started", { id: taskId, mode: "single" })
  }

  function bind(sessionId: string | undefined): void {
    if (parentId === sessionId) return
    parentId = sessionId
    for (const taskId of active) retire(taskId)
  }

  function sync(): void {
    if (parentId === undefined) return
    const seen = new Set<string>()
    for (const { record } of manager.list({ scope: "parent-session", session_id: parentId })) {
      seen.add(record.task_id)
      observe({ taskId: record.task_id, record })
    }
    for (const taskId of active) {
      if (!seen.has(taskId)) retire(taskId)
    }
  }

  return { bind, observe, sync }
}
