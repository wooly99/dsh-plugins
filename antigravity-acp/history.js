import { z } from 'zod'
import { activityTables } from './direct-activity.js'

const step = z.object({ at: z.number(), kind: z.string(), text: z.string() })
const trace = z.object({ id: z.string(), owner: z.string(), title: z.string(), status: z.string(), model: z.string(), level: z.string(), startedAt: z.number(), steps: z.array(step), dropped: z.number(), detail: z.string().optional() })
export const domainSpec = { name: 'antigravity_acp', version: 1, layout: 'per-record', tables: { ...activityTables, traces: { valueSchema: trace }, conversations: { valueSchema: z.object({ id: z.string(), through: z.number().int(), pending: z.boolean() }) } } }

export function createHistory(table, warn) {
  const live = new Map()
  return {
    read(owner, id) {
      const row = live.get(id) ?? table.get(id)
      if (!row || row.owner !== owner) return null
      return !live.has(id) && row.status === 'running' ? { ...row, status: 'interrupted' } : row
    },
    begin(job, owner, title) {
      const row = { id: job.id, owner, title, status: 'running', model: '', level: '', startedAt: Date.now(), steps: [], dropped: 0 }
      live.set(job.id, row)
      let timer, saving = Promise.resolve()
      const persist = () => {
        clearTimeout(timer); timer = undefined
        const snapshot = structuredClone(row)
        saving = saving.then(() => table.put(row.id, snapshot)).catch(e => warn(`Antigravity history: ${e.message}`))
        return saving
      }
      const dirty = () => { timer ??= setTimeout(persist, 1000) }
      dirty()
      return {
        onConfig(value) { Object.assign(row, value); dirty() },
        onAction(text, kind) {
          row.steps.push({ at: Date.now(), kind, text: text.slice(0, 540) })
          if (row.steps.length > 300) { row.steps.shift(); row.dropped++ }
          dirty()
        },
        async finish(outcome) {
          row.status = outcome.status
          if (outcome.detail) row.detail = outcome.detail
          await persist(); live.delete(row.id)
          return outcome
        },
      }
    },
  }
}
