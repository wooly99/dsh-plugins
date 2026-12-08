import { openConnection } from './protocol.js'
import { startTurn } from './runner.js'

const DEFAULT_IDLE_MS = 90_000

export function createWarmBridge({ idleMs = DEFAULT_IDLE_MS } = {}) {
  const slots = new Map()
  const draining = new Set()
  const ownerDraining = new Map()
  let closed = false

  function track(owner, promise) {
    const p = Promise.resolve(promise).catch(() => {})
    draining.add(p)
    let set
    if (owner) {
      set = ownerDraining.get(owner)
      if (!set) ownerDraining.set(owner, set = new Set())
      set.add(p)
    }
    p.finally(() => {
      draining.delete(p)
      if (set) {
        set.delete(p)
        if (set.size === 0) ownerDraining.delete(owner)
      }
    })
    return p
  }

  function clearIdle(slot) {
    if (!slot?.idleTimer) return
    clearTimeout(slot.idleTimer)
    slot.idleTimer = null
  }

  function destroyIdleSlot(slot) {
    clearIdle(slot)
    slot.dropped = true
    if (slots.get(slot.owner) === slot) slots.delete(slot.owner)
    return slot.conn ? track(slot.owner, slot.conn.close()) : Promise.resolve()
  }

  function parkSlot(slot) {
    slot.conn.setHandlers({
      onFrame(frame) {
        if (frame.method === 'session/update' && frame.params?.sessionId === slot.sessionId && frame.params.update?.sessionUpdate === 'config_option_update' && Array.isArray(frame.params.update.configOptions) && slot.session) {
          slot.session.configOptions = frame.params.update.configOptions
        }
      },
      onPermission: async () => ({ outcome: { outcome: 'cancelled' } }),
    })
    slot.busy = false
    slot.activeCancel = null
    slot.activeDone = null
    if (Number.isFinite(idleMs)) {
      slot.idleTimer = setTimeout(() => {
        if (!slot.busy && slots.get(slot.owner) === slot) void destroyIdleSlot(slot)
      }, Math.max(0, idleMs))
      slot.idleTimer.unref?.()
    }
  }

  async function drainOwner(owner, signal) {
    const pending = ownerDraining.get(owner)
    if (!pending?.size) return
    const wait = Promise.allSettled([...pending])
    if (!signal) { await wait; return }
    if (signal.aborted) throw signal.reason
    let onAbort
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason)
      signal.addEventListener('abort', onAbort, { once: true })
    })
    try { await Promise.race([wait, aborted]) } finally { signal.removeEventListener('abort', onAbort) }
  }

  async function drop(owner) {
    const slot = slots.get(owner)
    if (slot) {
      clearIdle(slot)
      slot.dropped = true
      slots.delete(owner)
      if (slot.busy) {
        try { slot.activeCancel?.() } catch {}
        await track(owner, slot.activeDone)
      } else if (slot.conn) {
        await track(owner, slot.conn.close())
      }
    }
    await drainOwner(owner)
  }

  async function close() {
    closed = true
    await Promise.allSettled([...slots.keys()].map(owner => drop(owner)))
    while (draining.size > 0) await Promise.allSettled([...draining])
  }

  function start(options) {
    const { owner, subprocess, cwd, resumeId } = options
    if (closed) {
      return { cancel() {}, done: Promise.resolve({ status: 'failed', detail: 'Antigravity warm bridge is closed.' }) }
    }
    if (typeof owner !== 'string' || !owner) {
      return { cancel() {}, done: Promise.resolve({ status: 'failed', detail: 'A DSH conversation is required for direct chat.' }) }
    }
    let allowed = false
    try { allowed = Boolean(options.fullAccess?.()) } catch { allowed = false }
    if (!allowed) {
      const detail = 'Antigravity requires a DSH Full access session.'
      options.job?.append?.(JSON.stringify({ method: 'acp/error', detail }) + '\n', { channel: 'log' })
      return { cancel() {}, done: drop(owner).then(() => ({ status: 'failed', detail })) }
    }

    const existing = slots.get(owner)
    if (existing?.busy) {
      return { cancel() {}, done: Promise.resolve({ status: 'failed', detail: 'An Antigravity run is already active for this owner.' }) }
    }

    const canReuse = Boolean(
      existing && !existing.dropped && !existing.conn?.dead
      && existing.subprocess === subprocess
      && existing.cwd === cwd
      && typeof resumeId === 'string' && resumeId.length > 0 && existing.sessionId === resumeId,
    )

    let slot
    if (canReuse) {
      slot = existing
      clearIdle(slot)
      slot.busy = true
    } else {
      if (existing) void destroyIdleSlot(existing)
      slot = { owner, subprocess, cwd, sessionId: undefined, conn: null, session: null, busy: true, activeCancel: null, activeDone: null, idleTimer: null, dropped: false }
      slots.set(owner, slot)
    }

    const task = startTurn(options, {
      async acquire({ signal, check, action, onFrame, onPermission }) {
        check()
        if (closed || slot.dropped) { signal.throwIfAborted(); throw new Error('Antigravity warm bridge was closed.') }
        if (canReuse && slot.conn && !slot.conn.dead) {
          slot.conn.setHandlers({ onFrame, onPermission })
          return { conn: slot.conn, session: slot.session }
        }
        if (slot.conn) {
          const deadConn = slot.conn
          slot.conn = null; slot.session = null; slot.sessionId = undefined
          await track(owner, deadConn.close())
        }
        await drainOwner(owner, signal)
        check()
        if (closed || slot.dropped) { signal.throwIfAborted(); throw new Error('Antigravity warm bridge was closed.') }
        action('phase', '正在连接 Antigravity')
        const conn = await openConnection(subprocess, cwd, signal, {
          onFrame,
          onPermission,
          onExit() {
            if (!slot.busy && slots.get(owner) === slot) void destroyIdleSlot(slot)
          },
        })
        slot.conn = conn
        check()
        const s = resumeId
          ? { ...await conn.guard(conn.connection.resumeSession({ sessionId: resumeId, cwd, mcpServers: [] }), signal), sessionId: resumeId }
          : await conn.guard(conn.connection.newSession({ cwd, mcpServers: [] }), signal)
        slot.sessionId = s.sessionId
        slot.session = { sessionId: s.sessionId, configOptions: s.configOptions, models: s.models }
        return { conn, session: slot.session }
      },
      async release(_handle, { keep, cancelSessionId }) {
        const alive = keep && !closed && !slot.dropped && slot.conn && !slot.conn.dead && slots.get(owner) === slot
        if (alive) {
          parkSlot(slot)
          return
        }
        clearIdle(slot)
        slot.dropped = true
        slot.busy = false
        slot.activeCancel = null
        slot.activeDone = null
        if (slots.get(owner) === slot) slots.delete(owner)
        if (slot.conn) {
          const conn = slot.conn
          slot.conn = null
          const closing = conn.close(cancelSessionId)
          track(owner, closing)
          await closing
        }
      },
    })

    slot.activeCancel = task.cancel
    slot.activeDone = task.done
    return task
  }

  return { start, drop, close }
}
