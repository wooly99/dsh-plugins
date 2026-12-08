import { catalogUsage, probeModels } from './catalog.js'
import manifest from './package.json' with { type: 'json' }
import { mkdtemp, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { ClientSideConnection, ndJsonStream, PROTOCOL_VERSION } from '@agentclientprotocol/sdk'

export function catalogOf(session) {
  const select = id => {
    const option = session.configOptions?.find(o => o.id === id && o.type === 'select')
    return { currentValue: option?.currentValue ?? '', options: (option?.options ?? []).flatMap(o => o.options ?? [o]).map(({ value, name }) => ({ value, name })) }
  }
  return { model: select('model'), level: select('thought_level'), variants: session.models?.availableModels ?? [] }
}

export async function configure(connection, session, selection, check, onUpdate) {
  let catalog = catalogOf(session)
  for (const [key, id] of [['model', 'model'], ['level', 'thought_level']]) {
    check()
    const value = selection?.[key]
    if (!value || value === catalog[key].currentValue) continue
    if (!catalog[key].options.some(o => o.value === value)) throw new Error(`Antigravity: ${id}=${value} is not available for this session`)
    const response = await connection.setSessionConfigOption({ sessionId: session.sessionId, configId: id, value })
    catalog = catalogOf({ ...session, configOptions: response.configOptions })
    onUpdate?.(response.configOptions)
    if (catalog[key].currentValue !== value) throw new Error(`Antigravity did not confirm ${id}=${value}`)
  }
  return catalog
}

export async function openConnection(subprocess, cwd, signal, { onFrame, onPermission, onExit } = {}) {
  const exe = await subprocess.resolveExecutable(process.platform === 'win32' ? 'agy.exe' : 'agy', undefined, signal)
  signal.throwIfAborted()
  const child = subprocess.spawn({ argv: [exe, 'acp'], cwd, stdio: { stdin: 'pipe', stdout: 'pipe', stderr: { maxBytes: 4096 } }, graceMs: 1000 })
  let dead = false, exitError, closing
  let frameHandler = onFrame, permissionHandler = onPermission
  const exitListeners = new Set()
  const markDead = error => {
    if (dead) return
    dead = true
    exitError = error
    for (const fn of exitListeners) fn(exitError)
    exitListeners.clear()
    onExit?.(exitError)
  }
  child.done.then(
    ({ exitCode, signal: sig }) => markDead(new Error(`agy acp exited before its reply (${sig ?? exitCode})`)),
    error => markDead(error instanceof Error ? error : new Error(String(error))),
  )
  const stream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout))
  const readable = stream.readable.pipeThrough(new TransformStream({
    transform(frame, next) { frameHandler?.(frame); next.enqueue(frame) },
  }))
  const client = {
    sessionUpdate() {},
    requestPermission(params) {
      return permissionHandler ? permissionHandler(params) : Promise.resolve({ outcome: { outcome: 'cancelled' } })
    },
  }
  const connection = new ClientSideConnection(() => client, { ...stream, readable })

  function guard(promise, sig) {
    promise.catch(() => {}) // the transport may already have rejected when the child exits
    if (dead) return Promise.reject(exitError)
    if (sig?.aborted) return Promise.reject(sig.reason)
    let onAbort, onDead
    const race = new Promise((_, reject) => {
      onDead = reject
      exitListeners.add(onDead)
      if (sig) { onAbort = () => reject(sig.reason); sig.addEventListener('abort', onAbort, { once: true }) }
    })
    return Promise.race([promise, race]).finally(() => {
      exitListeners.delete(onDead)
      if (sig && onAbort) sig.removeEventListener('abort', onAbort)
    })
  }

  function close(cancelSessionId) {
    return closing ??= (async () => {
      frameHandler = undefined
      permissionHandler = undefined
      if (cancelSessionId && !dead) {
        let timer
        try { await Promise.race([connection.cancel({ sessionId: cancelSessionId }), new Promise(r => { timer = setTimeout(r, 300) })]) } catch {} finally { clearTimeout(timer) }
      }
      try { child.stdin?.end() } catch {}
      if (!await child.waitForExit(AbortSignal.timeout(700))) {
        child.terminate()
        if (!await child.waitForExit(AbortSignal.timeout(10000))) throw new Error('Could not confirm agy process tree exit.')
      }
    })()
  }

  try {
    const init = await guard(connection.initialize({ protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: 'dsh-antigravity-acp', version: manifest.version } }), signal)
    if (init.protocolVersion !== PROTOCOL_VERSION) throw new Error(`Unsupported ACP version: ${init.protocolVersion}`)
    signal.throwIfAborted()
    return {
      connection,
      init,
      get dead() { return dead },
      guard,
      setHandlers({ onFrame: f, onPermission: p } = {}) { frameHandler = f; permissionHandler = p },
      close,
    }
  } catch (error) {
    await close().catch(() => {})
    throw error
  }
}

export async function connect(subprocess, cwd, signal, client, frameReceived, use) {
  const conn = await openConnection(subprocess, cwd, signal, {
    onFrame: frameReceived,
    onPermission: params => client.requestPermission(params),
  })
  let cancelId
  try {
    return await conn.guard(Promise.resolve().then(() => use(conn.connection, conn.init, id => { cancelId = id })), signal)
  } finally {
    await conn.close(signal.aborted ? cancelId : undefined)
  }
}

// Catalog discovery is not a delegation: no prompt, no client file/terminal
// capabilities, no permission grants, and no project config in the probe cwd.
export async function probeCatalog(subprocess, selection, lifetime, allModels = false) {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-agy-catalog-'))
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(20000)]), feed = catalogUsage()
  try {
    return await connect(subprocess, cwd, signal, { sessionUpdate() {}, requestPermission: async () => ({ outcome: { outcome: 'cancelled' } }) }, feed.observe, async c => {
      const s = await c.newSession({ cwd, mcpServers: [] })
      try {
        const base = await configure(c, s, selection, () => signal.throwIfAborted())
        return allModels ? await probeModels(c, cwd, base, feed, signal, catalogOf) : base
      }
      finally { if (!signal.aborted) await c.closeSession({ sessionId: s.sessionId }).catch(() => {}) }
    })
  } finally { await rmdir(cwd).catch(e => { if (e.code !== 'ENOTEMPTY') throw e }) }
}
