// ACP model choices do not declare a window. agy sends usage_update.size when
// the model changes, even in an empty session with no prompt. A missing event
// must not cause a late size from A to be attributed to B.
export function catalogUsage() {
  let waiting
  return {
    observe(frame) {
      const u = frame.params?.update
      if (waiting && frame.method === 'session/update' && frame.params?.sessionId === waiting.id && u?.sessionUpdate === 'usage_update' && Number.isSafeInteger(u.size) && u.size > 0) waiting.resolve(u.size)
    },
    async measure(sessionId, set, signal) {
      const report = Promise.withResolvers()
      waiting = { id: sessionId, resolve: report.resolve }
      let timer
      try {
        const result = await set()
        const size = await Promise.race([report.promise, new Promise(r => { timer = setTimeout(() => r(null), 1200) })])
        signal.throwIfAborted()
        return { result, size }
      } finally { waiting = undefined; clearTimeout(timer) }
    },
  }
}

export async function probeModels(connection, cwd, base, feed, signal, catalogOf) {
  const levelsByModel = {}, windows = {}
  // agy deduplicates equal usage within a session, even for different models.
  // Isolate those observations while sharing a single CLI process. No prompts.
  for (const { value } of base.model.options) {
    signal.throwIfAborted()
    const { sessionId } = await connection.newSession({ cwd, mcpServers: [] })
    try {
      const { result, size } = await feed.measure(sessionId, () => connection.setSessionConfigOption({sessionId, configId:'model', value}), signal)
      const current = catalogOf(result)
      if (current.model.currentValue !== value) throw new Error(`Antigravity did not confirm model=${value}`)
      if (!size) throw new Error(`Antigravity did not report context capacity for ${value}; refresh the model list to retry.`)
      levelsByModel[value] = current.level
      windows[value] = size
    } finally { if (!signal.aborted) await connection.closeSession({ sessionId }) }
  }
  return { ...base, levelsByModel, windows }
}
