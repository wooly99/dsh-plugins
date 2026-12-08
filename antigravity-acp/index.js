import Schema from '@deepseek-ai/schemastery'
import manifest from './package.json' with { type: 'json' }
import { startAntigravity } from './runner.js'
import { probeCatalog } from './protocol.js'
import { createWarmBridge } from './warm-bridge.js'
import { installActivity } from './direct-activity.js'
import { createHistory, domainSpec } from './history.js'
import { installDirect } from './direct.js'

export const name = 'antigravity-acp'
export const inject = ['tools', 'jobs', 'workingDirectory', 'subprocess', 'permissionPresets', 'sandboxPolicy', 'storageDomain', 'connection', 'configEditor', 'llm', 'agents', 'attachments', 'sessionQuery', 'fs']
export const Config = Schema.object({ model: Schema.string().default('').volatile(), level: Schema.string().default('').volatile() })

export function hasAccess(ctx, session) {
  return !!session && ctx.permissionPresets.current(session) === 'danger-full-access'
    && ctx.sandboxPolicy.resolve({ session }).mode === 'danger-full-access' && ctx.permissionPresets.resolve('danger-full-access').approval === 'never'
}

export function installBackground(ctx, { history, defaults, fullAccess, active }) {
  ctx.tools.register({
    name: 'subagent_antigravity',
    description: 'Delegate a task to the signed-in local Antigravity CLI. Returns a background job id. Full access only: ACP tool requests are automatically allowed (always, otherwise once).',
    parameters: { type: 'object', additionalProperties: false, required: ['description', 'prompt'], properties: {
      description: { type: 'string', description: 'Short title for the chat card.' }, prompt: { type: 'string', description: 'Self-contained task in the current working directory.' },
    } },
    output: { schema: { type: 'string' }, render: (_, id) => [{ type: 'text', text: `Antigravity background job: ${id}` }] },
    async execute({ description, prompt }, exec) {
      const session = exec.agent?.session
      if (!fullAccess(session)) throw new Error('Antigravity requires a DSH Full access session.')
      if (!description?.trim() || !prompt?.trim()) throw new Error('Provide a non-empty description and prompt.')
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      exec.signal.throwIfAborted()
      if (!fullAccess(session)) throw new Error('DSH Full access is no longer active.')
      const title = description.trim().replace(/[\r\n]+/g, ' '), owner = exec.agent.id
      return ctx.jobs.start({ kind: 'antigravity', label: title, owner, toolCall: { callId: exec.callId, rootCallId: exec.rootCallId }, run(job) {
        const trace = history.begin(job, owner, title)
        const task = startAntigravity({ subprocess: ctx.subprocess, cwd, prompt, job, selection: defaults(), fullAccess: () => fullAccess(session), onConfig: trace.onConfig, onAction: trace.onAction })
        const hooks = { cancel: task.cancel, done: task.done.then(trace.finish).finally(() => active.delete(hooks)) }
        active.set(hooks, session); return hooks
      } })
    },
  }, { when: ({ agent }) => fullAccess(agent?.session) })
}

export function lifecycle(ctx, close) {
  const life = new AbortController(), active = new Map()
  const fullAccess = session => !life.signal.aborted && hasAccess(ctx, session)
  ctx.effect(() => async () => {
    life.abort()
    const tasks = [...active.keys()]
    for (const task of tasks) task.cancel()
    await Promise.allSettled(tasks.map(x => x.done)); await close()
  })
  ctx.on('session/event', (session, e) => {
    if (e.type === 'permission/preset' && e.data.preset !== 'danger-full-access' || e.type === 'sandbox/mode' && e.data.mode !== 'danger-full-access' || e.type === 'approval/policy' && e.data.policy !== 'never') {
      for (const [task, owner] of active) if (owner === session) task.cancel()
    }
  })
  return { life, active, fullAccess }
}

export async function apply(ctx, config) {
  const domain = await ctx.storageDomain.open(domainSpec), pending = new Map()
  const bridge = createWarmBridge()
  let direct, activity
  const { life, active, fullAccess } = lifecycle(ctx, async () => { await direct?.dispose(); await activity?.dispose(); await Promise.allSettled([...pending.values()]); await domain.close() })
  activity = installActivity(ctx, domain)
  const traces = domain.table('traces'), resumes = domain.table('conversations')
  const history = createHistory(traces, message => ctx.logger.warn(message))
  const defaults = () => ({ model: config.model.get(), level: config.level.get() })
  let cache
  function getCatalog(selection = {}, fresh = false, allModels = false) {
    const key = JSON.stringify([selection.model || '', selection.level || '', allModels])
    if (!fresh && allModels && cache?.until > Date.now()) return Promise.resolve(cache.value)
    if (!pending.has(key)) pending.set(key, probeCatalog(ctx.subprocess, selection, life.signal, allModels).then(value => {
      if (allModels) cache = { value, until: Date.now() + 180000 }
      return value
    }).finally(() => pending.delete(key)))
    return pending.get(key)
  }
  async function settings({ action, model = '', level = '' }) {
    if (!['inspect', 'preview', 'save'].includes(action) || ![model, level].every(s => typeof s === 'string' && s.length <= 160)) throw new Error('Invalid Antigravity selection.')
    const selected = action === 'inspect' ? defaults() : { model, level }
    // A retired saved model should not lock the user out of the settings page.
    const catalog = action === 'inspect' ? await getCatalog({model: selected.model}, true).catch(() => getCatalog({}, true)) : await getCatalog(selected, true)
    if (action === 'save') await ctx.configEditor.edit(ctx.fiber.entry, current => ({ ...current, model, level }))
    return { bridgeVersion: manifest.version, saved: action === 'save' ? selected : defaults(), catalog }
  }
  const json = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control':'no-store'}})
  const post = (path, handler) => ctx.connection.fetch.register({ path, methods: ['POST'], requestBody: 'buffered', fetch: async req => {
    if (req.headers.get('content-type')?.split(';')[0] !== 'application/json' || req.headers.get('sec-fetch-site') === 'cross-site') return json({error:'Invalid request'}, 403)
    try { return json(await handler(await req.json())) } catch (e) { return json({error:e.message}, 400) }
  } })
  post('/api/antigravity-acp/settings', settings)
  ctx.connection.fetch.register({ path: '/api/antigravity-acp/trace', methods: ['GET'], requestBody: 'buffered', fetch: request => {
    const q = new URL(request.url).searchParams
    return json(history.read(q.get('sessionId'), q.get('jobId')))
  } })
  ctx.tools.register({ name: 'antigravity_settings', description:'Inspect the signed-in Antigravity model catalog or save defaults for subsequent delegated jobs. Empty values follow agy. Does not change the chat model.',
    parameters:{ type:'object', required:['action'], additionalProperties:false, properties:{action:{type:'string',enum:['inspect','save']},model:{type:'string'},level:{type:'string'}} },
    output:{schema:{type:'string'},render:(_,v)=>[{type:'text',text:v}]}, async execute(args, exec) {
      if (!fullAccess(exec.agent?.session)) throw new Error('Full access required.')
      return JSON.stringify(await settings(args))
    },
  }, { when: ({agent}) => fullAccess(agent?.session) })
  installBackground(ctx, { history, defaults, active, fullAccess })
  direct = installDirect(ctx, { activity, getCatalog: () => getCatalog({}, false, true), start: bridge.start, dropConnection: bridge.drop, closeConnections: bridge.close, fullAccess, lifetimeSignal: life.signal,
    // If the previous prompt was interrupted, rebuild from the DSH transcript
    // instead of trusting a possibly partially accepted ACP turn.
    getResume: owner => { const state = resumes.get(owner); return state?.pending ? undefined : state?.id },
    getCursor: owner => resumes.get(owner)?.through ?? -1,
    setResume: (owner, id) => resumes.put(owner, { id, through: -1, pending: true }),
    setCursor: (owner, through) => resumes.update(owner, state => ({ ...state, through, pending: false })),
  })
  ctx.on('api-session/removed', async id => {
    await bridge.drop(id)
    await traces.deleteMany([...traces.entries()].filter(([, row]) => row.owner === id).map(([key]) => key))
    await resumes.delete(id)
  })
}
