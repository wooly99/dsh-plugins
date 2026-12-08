import { openConnection, configure } from './protocol.js'
import { commandDisplay, displayFileName } from './command-display.js'

const clean = v => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 260) : ''
const display = option => option.options.find(o => o.value === option.currentValue)?.name ?? option.currentValue

function isUserText(content) {
  const audience = content?.annotations?.audience
  return content?.type === 'text' && typeof content.text === 'string' && content.text.length > 0 &&
    (audience == null || (Array.isArray(audience) && audience.includes('user')))
}

export function startTurn(options, lease) {
  const { prompt, job, fullAccess, selection, onSession, onMessage, onThought, onAction, onConfig } = options
  const stop = new AbortController(), { signal } = stop
  const log = event => job?.append?.(JSON.stringify(event) + '\n', { channel: 'log' })
  const calls = new Map()
  let sessionId, sessionState, accepting = false, accessLost = false, text = '', messageId, boundary = false, lastAction = ''

  function check() {
    signal.throwIfAborted()
    if (!fullAccess()) throw new Error('Antigravity requires a DSH Full access session.')
  }
  function action(kind, label, identity = '', metadata) {
    const key = JSON.stringify([kind, label, identity, metadata ?? null])
    if (key === lastAction) return
    lastAction = key
    job?.updateProgress?.(label)
    if (metadata !== undefined) onAction?.(label, kind, metadata)
    else onAction?.(label, kind)
  }
  function frameReceived(frame) {
    if (frame.method === 'session/update' || frame.method === 'session/request_permission') log(frame)
    if (frame.method === 'session/update' && frame.params?.sessionId === sessionId && frame.params.update?.sessionUpdate === 'config_option_update' && Array.isArray(frame.params.update.configOptions) && sessionState) {
      sessionState.configOptions = frame.params.update.configOptions
    }
    if (!accepting || signal.aborted || frame.method !== 'session/update' || frame.params?.sessionId !== sessionId) return
    const u = frame.params.update
    switch (u?.sessionUpdate) {
      case 'agent_message_chunk':
        if (!isUserText(u.content)) break
        if (u.messageId != null ? u.messageId !== messageId : boundary) text = ''
        text += u.content.text; messageId = u.messageId; boundary = false
        action('message', '正在回复'); onMessage?.(u.content.text, u.messageId); break
      case 'agent_thought_chunk':
        boundary = true; action('thought', '正在思考')
        if (isUserText(u.content)) onThought?.(u.content.text, u.messageId)
        break
      case 'plan':
        boundary = true; action('plan', clean(u.entries?.find(x => x.status === 'in_progress')?.content ?? u.entries?.[0]?.content) || '更新计划'); break
      case 'tool_call': case 'tool_call_update': {
        boundary = true
        const id = u.toolCallId, old = calls.get(id) ?? {}
        // agy uses the same title ("File …") for reading and writing; kind is the verb.
        const kind = u.kind || old.kind
        const title = clean(u.title) || old.title || kind || '工具调用'
        const input = u.rawInput ?? {}
        const path = input.Path ?? input.path ?? input.file_path ?? input.AbsolutePath ?? input.TargetFile
        const target = clean(path ?? input.query ?? input.Query ?? input.SearchQuery ?? input.command ?? input.CommandLine ?? input.Url ?? input.url ?? u.locations?.[0]?.path) || old.target || ''
        const fileName = displayFileName(path ?? u.locations?.[0]?.path) ?? old.fileName
        const status = u.status || old.status || ''
        // Use the full, untrimmed ACP input for classification, never a truncated display target.
        const rawCommand = input.CommandLine ?? input.command ?? input.commandLine
        const shell = kind === 'execute' && (rawCommand == null ? old.shell ?? commandDisplay(u.title) : commandDisplay(rawCommand))
        const meta = { id, title, target, status, ...(kind && { kind }), ...(fileName && { fileName }), ...(shell && { shell }) }
        calls.set(id, meta)
        const state = ({ completed: '已完成', failed: '失败', pending: '准备', in_progress: '执行中' })[status] ?? '工具更新'
        action('tool', `${state}：${title}${target && !title.includes(target) ? ' · ' + target : ''}`, id, meta); break
      }
    }
  }
  async function requestPermission({ sessionId: requested, options: permOptions, toolCall }) {
    const allowed = fullAccess()
    if (!allowed) accessLost = true
    const eligible = accepting && requested === sessionId && !signal.aborted && allowed
    const option = eligible && (permOptions.find(o => o.kind === 'allow_always') ?? permOptions.find(o => o.kind === 'allow_once'))
    const outcome = option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' }
    log({ method: 'permission/decision', sessionId: requested, toolCallId: toolCall.toolCallId, outcome, ...(option && { kind: option.kind }) })
    action('permission', `${option ? option.kind === 'allow_always' ? '始终允许' : '允许一次' : '未授权'}：${clean(toolCall.title) || toolCall.toolCallId}`)
    return { outcome }
  }

  async function run() {
    let handle, keep = false
    try {
      try {
        check()
        handle = await lease.acquire({ signal, check, action, onFrame: frameReceived, onPermission: requestPermission })
        const { conn, session } = handle
        sessionState = session
        sessionId = session.sessionId
        check()
        const catalog = await conn.guard(configure(conn.connection, session, selection, check, opts => { session.configOptions = opts }), signal)
        onConfig?.({ model: display(catalog.model) || session.models?.currentModelId || '', level: display(catalog.level) })
        const blocks = typeof prompt === 'string' ? [{ type: 'text', text: prompt }] : prompt
        if (blocks.some(b => b.type === 'image') && !conn.init.agentCapabilities?.promptCapabilities?.image) throw new Error('This agy session does not accept images.')
        if (blocks.some(b => b.type === 'resource') && !conn.init.agentCapabilities?.promptCapabilities?.embeddedContext) throw new Error('This agy session does not accept embedded files.')
        await conn.guard(Promise.resolve().then(() => onSession?.(sessionId)), signal)
        check()
        accepting = true
        action('status', '等待 Antigravity 更新')
        const { stopReason } = await conn.guard(conn.connection.prompt({ sessionId, prompt: blocks }), signal)
        if (stopReason === 'cancelled') return { status: 'killed' }
        if (stopReason !== 'end_turn') return { status: 'failed', detail: stopReason, result: text }
        keep = !signal.aborted && !accessLost && fullAccess()
        return { status: 'completed', result: text || (job ? '(Antigravity returned no text.)' : '') }
      } finally {
        accepting = false
        await lease.release(handle, { keep, cancelSessionId: signal.aborted ? sessionId : undefined })
      }
    } catch (error) {
      if (signal.aborted) return { status: 'killed' }
      const detail = error.code === 'SUBPROCESS_EXECUTABLE_NOT_FOUND' ? 'agy not found on the DSH PATH; install the official Antigravity CLI and restart DSH.' : error.message ?? String(error)
      log({ method: 'acp/error', detail }); return { status: 'failed', detail }
    }
  }
  return { done: run(), cancel: () => stop.abort() }
}

export function startAntigravity(options) {
  const { subprocess, cwd, resumeId } = options
  let conn
  return startTurn(options, {
    async acquire({ signal, check, action, onFrame, onPermission }) {
      action('phase', '正在连接 Antigravity')
      conn = await openConnection(subprocess, cwd, signal, { onFrame, onPermission })
      check()
      const s = resumeId
        ? { ...await conn.guard(conn.connection.resumeSession({ sessionId: resumeId, cwd, mcpServers: [] }), signal), sessionId: resumeId }
        : await conn.guard(conn.connection.newSession({ cwd, mcpServers: [] }), signal)
      return { conn, session: { sessionId: s.sessionId, configOptions: s.configOptions, models: s.models } }
    },
    async release(_handle, { cancelSessionId }) {
      if (conn) await conn.close(cancelSessionId)
    },
  })
}
