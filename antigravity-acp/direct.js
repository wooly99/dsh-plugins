import { prepareHandoff } from './transcript.js'
import { normalizeFileLinks } from './file-links.js'
import { RECEIPT, nativeTurn, registerReceipts } from './native-steps.js'
import {
  DEFAULT_MAX_INLINE_FILE_BYTES,
  DEFAULT_MAX_TOTAL_INLINE_FILE_BYTES,
  buildAcpPrompt,
  directError,
  hasUsableUserContent,
  isRealUserMessage,
} from './direct-content.js'

export const DIRECT_PROVIDER_ID = 'antigravity'
export const DIRECT_PROVIDER_NAME = 'Antigravity'

const DEFAULT_CATALOG_TTL_MS = 15_000
const VARIANT_SEPARATORS = ['::', '/', '@', ':']

const NO_RETRY_POLICY = Object.freeze({
  mode: 'normal',
  maxRetries: 0,
  retryableCodes: Object.freeze(['TRANSPORT']),
  initialDelayMs: 500,
  maxDelayMs: 10_000,
  jitterRatio: 0.1,
})

function serviceOf(ctx, name) {
  return typeof ctx?.get === 'function' ? ctx.get(name) ?? ctx[name] : ctx?.[name]
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.length > 0
}

function normalizeOptions(list, label) {
  if (list === undefined || list === null) return []
  if (!Array.isArray(list)) {
    throw directError(`Antigravity catalog ${label} must be an array.`, 'INVALID_CATALOG')
  }
  const seen = new Set()
  const result = []
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object'
      || !nonEmptyString(entry.value)
      || !nonEmptyString(entry.name)
      || seen.has(entry.value)) {
      throw directError(`Antigravity catalog ${label} contains an invalid or duplicate entry.`, 'INVALID_CATALOG')
    }
    seen.add(entry.value)
    result.push(Object.freeze({ value: entry.value, name: entry.name }))
  }
  return Object.freeze(result)
}

function normalizeVariants(list) {
  if (list === undefined || list === null) return []
  if (!Array.isArray(list)) {
    throw directError('Antigravity catalog variants must be an array.', 'INVALID_CATALOG')
  }
  const seen = new Set()
  const result = []
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object'
      || !nonEmptyString(entry.modelId)
      || !nonEmptyString(entry.name)
      || seen.has(entry.modelId)) {
      throw directError('Antigravity catalog variants contains an invalid or duplicate entry.', 'INVALID_CATALOG')
    }
    seen.add(entry.modelId)
    result.push(Object.freeze({
      modelId: entry.modelId,
      name: entry.name,
      ...(nonEmptyString(entry.model) ? { model: entry.model } : {}),
      ...(nonEmptyString(entry.level) ? { level: entry.level } : {}),
    }))
  }
  return Object.freeze(result)
}

function resolveVariantSelection(variant, modelOptions, levelOptions, defaultLevel) {
  if (variant.model !== undefined) {
    if (modelOptions.length > 0 && !modelOptions.some(m => m.value === variant.model)) {
      return undefined
    }
    const level = variant.level ?? defaultLevel
    if (level !== undefined && levelOptions.length > 0 && !levelOptions.some(l => l.value === level)) {
      return undefined
    }
    return Object.freeze({ model: variant.model, level })
  }
  if (modelOptions.length === 0) {
    return Object.freeze({ model: variant.modelId, level: variant.level ?? defaultLevel })
  }
  if (modelOptions.some(m => m.value === variant.modelId)) {
    return Object.freeze({ model: variant.modelId, level: defaultLevel })
  }
  const matches = []
  for (const model of modelOptions) {
    for (const level of levelOptions) {
      for (const sep of VARIANT_SEPARATORS) {
        if (variant.modelId === `${model.value}${sep}${level.value}`) {
          matches.push({ model: model.value, level: level.value })
        }
      }
    }
  }
  if (matches.length === 1) {
    return Object.freeze(matches[0])
  }
  return undefined
}

function normalizeCatalog(raw) {
  if (raw === null || typeof raw !== 'object') {
    throw directError('Antigravity catalog returned an invalid payload.', 'INVALID_CATALOG')
  }
  const models = normalizeOptions(raw.model?.options, 'model.options')
  const levels = normalizeOptions(raw.level?.options, 'level.options')
  const variants = normalizeVariants(raw.variants)

  const rawCurrentModel = nonEmptyString(raw.model?.currentValue) ? raw.model.currentValue : undefined
  const currentModel = rawCurrentModel !== undefined && models.some(m => m.value === rawCurrentModel)
    ? rawCurrentModel
    : undefined

  const rawCurrentLevel = nonEmptyString(raw.level?.currentValue) ? raw.level.currentValue : undefined
  const defaultLevel = rawCurrentLevel !== undefined && levels.some(l => l.value === rawCurrentLevel)
    ? rawCurrentLevel
    : undefined

  const levelsByModel = new Map()
  if (raw.levelsByModel !== undefined && raw.levelsByModel !== null) {
    if (typeof raw.levelsByModel !== 'object' || Array.isArray(raw.levelsByModel)) {
      throw directError('Antigravity catalog levelsByModel must be an object.', 'INVALID_CATALOG')
    }
    for (const [modelId, entry] of Object.entries(raw.levelsByModel)) {
      const opts = normalizeOptions(entry?.options, `levelsByModel[${modelId}].options`)
      const rawCurrent = nonEmptyString(entry?.currentValue) ? entry.currentValue : undefined
      const def = rawCurrent !== undefined && opts.some(l => l.value === rawCurrent) ? rawCurrent : undefined
      levelsByModel.set(modelId, Object.freeze({
        levels: opts,
        levelsById: new Map(opts.map(l => [l.value, l])),
        defaultLevel: def,
        rawCurrentLevel: rawCurrent,
      }))
    }
  }

  const modelsById = new Map(models.map(m => [m.value, m]))
  const levelsById = new Map(levels.map(l => [l.value, l]))
  const variantsById = new Map(variants.map(v => [v.modelId, v]))

  return Object.freeze({
    models,
    levels,
    variants,
    currentModel,
    defaultLevel,
    rawCurrentLevel,
    modelsById,
    levelsById,
    levelsByModel,
    variantsById,
    windows: new Map(Object.entries(raw.windows ?? {}).filter(([, v]) => Number.isSafeInteger(v) && v > 0)),
  })
}

function modelLevelInfo(snapshot, modelValue) {
  return snapshot.levelsByModel.get(modelValue) ?? {
    levels: snapshot.levels,
    levelsById: snapshot.levelsById,
    defaultLevel: snapshot.defaultLevel,
    rawCurrentLevel: snapshot.rawCurrentLevel,
  }
}

function buildResolvedModel(providerId, snapshot, modelId) {
  const modelOpt = snapshot.modelsById.get(modelId)
  if (modelOpt !== undefined) {
    const levelInfo = modelLevelInfo(snapshot, modelOpt.value)
    const info = {
      provider: providerId,
      id: modelOpt.value,
      name: modelOpt.name,
      inputModalities: ['text', 'image'],
      ...(snapshot.windows.has(modelId) ? { context: { contextWindow: snapshot.windows.get(modelId) } } : {}),
    }
    if (levelInfo.levels.length > 0) {
      info.reasoning = {
        efforts: levelInfo.levels.map(l => ({ id: l.value, name: l.name })),
        ...(levelInfo.defaultLevel !== undefined ? { defaultEffort: levelInfo.defaultLevel } : {}),
      }
    }
    return { kind: 'model', info, modelValue: modelOpt.value, levelInfo }
  }

  const variant = snapshot.variantsById.get(modelId)
  if (variant !== undefined) {
    const selection = resolveVariantSelection(variant, snapshot.models, snapshot.levels, snapshot.defaultLevel)
    if (selection !== undefined) {
      return {
        kind: 'variant',
        info: {
          provider: providerId,
          id: variant.modelId,
          name: variant.name,
          inputModalities: ['text', 'image'],
          ...(snapshot.windows.has(selection.model) ? { context: { contextWindow: snapshot.windows.get(selection.model) } } : {}),
        },
        selection,
      }
    }
  }

  return undefined
}

function resolveStartSelection(providerId, snapshot, modelId, reasoningEffort) {
  const resolved = buildResolvedModel(providerId, snapshot, modelId)
  if (resolved === undefined) {
    throw directError(`Antigravity model "${modelId}" is not in the active catalog.`, 'UNKNOWN_MODEL')
  }
  if (resolved.kind === 'variant') {
    if (reasoningEffort !== undefined) {
      throw directError(
        `Antigravity variant "${modelId}" does not accept a separate reasoning effort.`,
        'UNSUPPORTED_REASONING_EFFORT',
      )
    }
    return { model: resolved.selection.model, level: resolved.selection.level }
  }

  const { levels, levelsById, defaultLevel, rawCurrentLevel } = resolved.levelInfo
  if (levels.length === 0) {
    if (reasoningEffort !== undefined) {
      throw directError(
        `Antigravity model "${modelId}" does not support reasoning effort "${reasoningEffort}".`,
        'UNSUPPORTED_REASONING_EFFORT',
      )
    }
    return { model: resolved.modelValue, level: rawCurrentLevel }
  }

  const effectiveLevel = reasoningEffort ?? defaultLevel
  if (effectiveLevel !== undefined && !levelsById.has(effectiveLevel)) {
    throw directError(
      `Antigravity model "${modelId}" does not support reasoning effort "${effectiveLevel}".`,
      'UNSUPPORTED_REASONING_EFFORT',
    )
  }
  return { model: resolved.modelValue, level: effectiveLevel }
}

function raceWithSignal(promise, signal, message = 'Operation aborted.') {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(directError(message, 'ABORTED', { cause: signal.reason }))
  return new Promise((resolve, reject) => {
    const onAbort = () => { reject(directError(message, 'ABORTED', { cause: signal.reason })) }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => { signal.removeEventListener('abort', onAbort); resolve(value) },
      error => { signal.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

function createChunkQueue() {
  const buffer = []
  let wake
  let ended = false
  return {
    push(chunk) {
      if (ended) return
      buffer.push(chunk)
      if (wake) {
        const fn = wake
        wake = undefined
        fn()
      }
    },
    end() {
      if (ended) return
      ended = true
      if (wake) {
        const fn = wake
        wake = undefined
        fn()
      }
    },
    async *iterate() {
      while (true) {
        if (buffer.length > 0) {
          yield buffer.shift()
          continue
        }
        if (ended) return
        await new Promise(resolve => { wake = resolve })
      }
    },
  }
}

function verifyBoundMessagesMatch(optionsMessages, binding) {
  if (!Array.isArray(optionsMessages) || binding.messageIds.length === 0) return false
  const firstId = binding.messageIds[0]
  const firstIdx = optionsMessages.findIndex(message => message?.id === firstId)
  if (firstIdx === -1) return false

  const tail = optionsMessages.slice(firstIdx)
  // No assistant or tool message may appear after the current step's admitted user input.
  if (tail.some(message => message?.role === 'assistant' || message?.role === 'tool')) return false

  const tailUserIds = tail.filter(isRealUserMessage).map(message => message.id)
  if (tailUserIds.length !== binding.messageIds.length) return false
  for (let i = 0; i < tailUserIds.length; i += 1) {
    if (tailUserIds[i] !== binding.messageIds[i]) return false
  }
  return true
}

function isPermissionDowngradeEvent(event) {
  if (!event || typeof event !== 'object') return false
  return event.type === 'permission/preset' && event.data.preset !== 'danger-full-access'
    || event.type === 'sandbox/mode' && event.data.mode !== 'danger-full-access'
    || event.type === 'approval/policy' && event.data.policy !== 'never'
}

export function installDirect(ctx, options = {}) {
  const {
    getCatalog,
    start,
    fullAccess,
    lifetimeSignal,
    getResume,
    setResume,
    getCursor = () => -1,
    setCursor = async () => {},
    prepareHistory = prepareHandoff,
    providerId = DIRECT_PROVIDER_ID,
    providerName = DIRECT_PROVIDER_NAME,
    catalogTtlMs = DEFAULT_CATALOG_TTL_MS,
    maxInlineFileBytes = DEFAULT_MAX_INLINE_FILE_BYTES,
    maxTotalInlineFileBytes = DEFAULT_MAX_TOTAL_INLINE_FILE_BYTES,
    activity,
    dropConnection = () => {},
    closeConnections = () => {},
  } = options

  const llm = serviceOf(ctx, 'llm')
  if (typeof llm?.registerAdapter !== 'function') {
    throw directError('DSH ctx.llm.registerAdapter is required to install Antigravity direct mode.', 'INVALID_ADAPTER')
  }
  if (typeof getCatalog !== 'function') {
    throw directError('installDirect requires a getCatalog() function.', 'INVALID_CONFIG')
  }
  if (typeof start !== 'function') {
    throw directError('installDirect requires a start() function.', 'INVALID_CONFIG')
  }
  if (typeof fullAccess !== 'function') {
    throw directError('installDirect requires a fullAccess(session) predicate.', 'INVALID_CONFIG')
  }
  if (getResume !== undefined && typeof getResume !== 'function') {
    throw directError('installDirect getResume must be a function when provided.', 'INVALID_CONFIG')
  }
  if (setResume !== undefined && typeof setResume !== 'function') {
    throw directError('installDirect setResume must be a function when provided.', 'INVALID_CONFIG')
  }

  let disposed = Boolean(lifetimeSignal?.aborted)
  let disposePromise
  let cachedCatalog
  let cachedAt = 0
  let catalogGeneration = 0
  let inFlightCatalog

  // Active step bindings captured from `agent/pre-step`, keyed by sessionId.
  const bindings = new Map()
  // Active direct ACP runs, keyed by sessionId (at most one per session).
  const activeRuns = new Map()
  const deliveries = new Map()
  const tools = serviceOf(ctx, 'tools')
  // Cordis returns a fresh scoped proxy on each get. Keep this mount's injected
  // service stable so an otherwise identical turn can reuse the live CLI.
  const subprocess = serviceOf(ctx, 'subprocess')
  const offReceipts = tools?.register && registerReceipts(tools, deliveries, providerId, safeFullAccess)
  function retire(id, reason) {
    deliveries.get(id)?.close(reason)
    deliveries.delete(id)
  }
  // Fallback in-memory resume map when caller does not supply external persistence callbacks.
  const memoryResumes = new Map()

  function safeFullAccess(session) {
    if (disposed || lifetimeSignal?.aborted || !session) return false
    try {
      return fullAccess(session) === true
    } catch {
      return false
    }
  }

  function clearBinding(sessionId, expected) {
    const current = bindings.get(sessionId)
    if (!current) return
    if (expected !== undefined && current !== expected) return
    current.cleanup?.()
    bindings.delete(sessionId)
  }

  function setBinding(sessionId, binding) {
    clearBinding(sessionId)
    const onAbort = () => { clearBinding(sessionId, binding) }
    binding.signal?.addEventListener?.('abort', onAbort, { once: true })
    binding.cleanup = () => { binding.signal?.removeEventListener?.('abort', onAbort) }
    bindings.set(sessionId, binding)
  }

  async function loadCatalog(signal, { force = false } = {}) {
    if (disposed || lifetimeSignal?.aborted) {
      throw directError('Antigravity direct adapter has been disposed.', 'ABORTED')
    }
    signal?.throwIfAborted()
    const now = Date.now()
    if (!force && cachedCatalog !== undefined && (now - cachedAt) < catalogTtlMs) {
      return cachedCatalog
    }
    if (!inFlightCatalog) {
      const generation = catalogGeneration
      let pending
      pending = Promise.resolve()
        .then(() => getCatalog())
        .then(raw => {
          const snapshot = normalizeCatalog(raw)
          if (generation === catalogGeneration) {
            cachedCatalog = snapshot
            cachedAt = Date.now()
          }
          return snapshot
        })
        .finally(() => {
          if (inFlightCatalog === pending) inFlightCatalog = undefined
        })
      inFlightCatalog = pending
    }
    const combinedSignal = lifetimeSignal && signal
      ? AbortSignal.any([lifetimeSignal, signal])
      : (signal ?? lifetimeSignal)
    return raceWithSignal(inFlightCatalog, combinedSignal, 'Antigravity catalog lookup was aborted.')
  }

  async function resolveCatalogEntry(modelId, signal) {
    const hadFreshCache = cachedCatalog !== undefined && (Date.now() - cachedAt) < catalogTtlMs
    const snapshot = await loadCatalog(signal)
    const found = buildResolvedModel(providerId, snapshot, modelId)
    if (found !== undefined) return { snapshot, resolved: found }
    if (hadFreshCache) {
      const refreshed = await loadCatalog(signal, { force: true })
      const retryFound = buildResolvedModel(providerId, refreshed, modelId)
      if (retryFound !== undefined) return { snapshot: refreshed, resolved: retryFound }
    }
    throw directError(`Antigravity model "${modelId}" is not available in the catalog.`, 'UNKNOWN_MODEL')
  }

  async function resolveCwd(agent, signal) {
    const wd = serviceOf(ctx, 'workingDirectory')
    if (typeof wd?.ensure === 'function') {
      const cwd = await wd.ensure(agent, signal)
      signal?.throwIfAborted()
      if (nonEmptyString(cwd)) return cwd
    } else if (typeof wd?.get === 'function') {
      const cwd = wd.get(agent.session)
      if (nonEmptyString(cwd)) return cwd
    } else if (nonEmptyString(agent.session?.header?.cwd)) {
      return agent.session.header.cwd
    }
    throw directError('Working directory is unavailable for this DSH session.', 'INVALID_REQUEST')
  }

  async function readResumeId(owner, signal) {
    signal?.throwIfAborted()
    if (getResume) {
      const value = await raceWithSignal(Promise.resolve().then(() => getResume(owner)), signal, 'Resume lookup aborted.')
      return nonEmptyString(value) ? value : undefined
    }
    return memoryResumes.get(owner)
  }

  async function persistResumeId(owner, agyId) {
    if (!nonEmptyString(agyId)) return
    if (setResume) {
      await setResume(owner, agyId)
    } else {
      memoryResumes.set(owner, agyId)
    }
  }

  function finishErrorChunk(code, message) {
    return { type: 'finish', reason: { kind: 'error', failure: { code, message } } }
  }

  function finishAbortedChunk(message) {
    return { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message } } }
  }

  function verifyRequestContext(reqOptions) {
    if (disposed || lifetimeSignal?.aborted) {
      throw directError('Antigravity direct adapter has been disposed.', 'ABORTED')
    }
    if (reqOptions.provider !== providerId) {
      throw directError(`Antigravity adapter does not own provider "${reqOptions.provider}".`, 'NO_ADAPTER')
    }
    if (reqOptions.purpose !== undefined) {
      throw directError(
        `Antigravity direct mode refuses auxiliary request purpose "${String(reqOptions.purpose)}".`,
        'INVALID_REQUEST',
      )
    }
    if (reqOptions.system !== undefined) {
      throw directError(
        'Antigravity direct mode refuses one-shot requests with an explicit system prompt.',
        'INVALID_REQUEST',
      )
    }
    const sessionId = reqOptions.sessionId
    if (!nonEmptyString(sessionId)) {
      throw directError('Antigravity direct mode requires a live DSH sessionId.', 'INVALID_REQUEST')
    }

    const agents = serviceOf(ctx, 'agents')
    if (typeof agents?.get !== 'function') {
      throw directError('DSH ctx.agents service is unavailable; cannot verify session ownership.', 'INVALID_REQUEST')
    }
    const agent = agents.get(sessionId)
    if (!agent || agent.id !== sessionId || !agent.session) {
      throw directError(`DSH session "${sessionId}" has no live Agent; refusing to start Antigravity.`, 'INVALID_REQUEST')
    }
    if (typeof agents.currentInitiator === 'function') {
      const initiator = agents.currentInitiator()
      if (initiator !== agent) {
        throw directError('Antigravity direct mode only runs inside the owning DSH Agent turn.', 'INVALID_REQUEST')
      }
    }

    const binding = bindings.get(sessionId)
    if (!binding) {
      throw directError(
        'Antigravity direct mode requires an active DSH turn with a real user submission.',
        'INVALID_REQUEST',
      )
    }
    if (binding.consumed) {
      throw directError('This DSH step was already dispatched to Antigravity.', 'INVALID_REQUEST')
    }
    if (binding.agent !== agent || binding.session !== agent.session) {
      throw directError('DSH session binding mismatch; refusing to dispatch.', 'INVALID_REQUEST')
    }
    if (!reqOptions.signal || binding.signal !== reqOptions.signal) {
      throw directError('Request signal does not match the active DSH turn scope.', 'INVALID_REQUEST')
    }
    if (binding.modelSelection.provider !== reqOptions.provider
      || binding.modelSelection.model !== reqOptions.model
      || (binding.modelSelection.reasoningEffort !== undefined
        && binding.modelSelection.reasoningEffort !== reqOptions.reasoningEffort)) {
      throw directError('Request model does not match the bound DSH step selection.', 'INVALID_REQUEST')
    }
    const continuation = binding.continuation
    const receipt = continuation?.awaiting
    const last = reqOptions.messages?.findLast(m => m.role === 'assistant' || m.role === 'tool' || isRealUserMessage(m))
    if (continuation ? (!receipt || deliveries.get(sessionId) !== continuation || last?.role !== 'tool' || last.toolCallId !== receipt.id) : !verifyBoundMessagesMatch(reqOptions.messages, binding)) {
      throw directError('Request messages do not match the bound DSH turn user submission.', 'INVALID_REQUEST')
    }
    if (!continuation && (activeRuns.has(sessionId) || deliveries.has(sessionId))) {
      throw directError('An Antigravity direct run is already active for this DSH session.', 'INVALID_REQUEST')
    }

    // Consume binding one-shot before any async work so retries/duplicates cannot reuse it.
    binding.consumed = true
    clearBinding(sessionId, binding)
    return { agent, session: agent.session, sessionId, userMessages: binding.userMessages, turn: binding.turn, step: binding.step, continuation }
  }

  async function* streamWithSnapshot(reqOptions, capturedSnapshot) {
    let context
    try {
      context = verifyRequestContext(reqOptions)
    } catch (error) {
      const code = typeof error?.code === 'string' ? error.code : 'INVALID_REQUEST'
      const message = error instanceof Error ? error.message : String(error)
      yield code === 'ABORTED' ? finishAbortedChunk(message) : finishErrorChunk(code, message)
      return
    }

    const { agent, session, sessionId, userMessages } = context
    const signal = reqOptions.signal

    if (signal.aborted) {
      yield finishAbortedChunk('Antigravity request was cancelled before start.')
      return
    }
    if (!safeFullAccess(session)) {
      yield finishErrorChunk('PERMISSION_DENIED', '发送前请把当前会话的权限切到「完全权限」。Antigravity requires DSH Full access.')
      return
    }

    if (context.continuation) {
      // No new prompt, session/new, catalog probe or permission request for this step.
      yield* context.continuation.part()
      return
    }
    let snapshot = capturedSnapshot
    let selection
    let cwd
    let prompt
    let resumeId, handoff
    try {
      if (snapshot === undefined) {
        snapshot = (await resolveCatalogEntry(reqOptions.model, signal)).snapshot
      }
      selection = resolveStartSelection(providerId, snapshot, reqOptions.model, reqOptions.reasoningEffort)
      cwd = await resolveCwd(agent, signal)
      signal.throwIfAborted()
      if (!safeFullAccess(session)) {
        yield finishErrorChunk('PERMISSION_DENIED', 'DSH Full access is no longer active.')
        return
      }
      resumeId = await readResumeId(sessionId, signal)
      handoff = await prepareHistory(ctx, sessionId, userMessages, resumeId, await getCursor(sessionId), providerId)
      prompt = await buildAcpPrompt(ctx, handoff.messages, {
        signal,
        maxInlineFileBytes,
        maxTotalInlineFileBytes,
      })
      signal.throwIfAborted()
      if (disposed || lifetimeSignal?.aborted) {
        yield finishAbortedChunk('Antigravity plugin was disposed before start.')
        return
      }
      if (!safeFullAccess(session)) {
        yield finishErrorChunk('PERMISSION_DENIED', 'DSH Full access is no longer active.')
        return
      }
    } catch (error) {
      if (signal.aborted || lifetimeSignal?.aborted || disposed || error?.code === 'ABORTED') {
        yield finishAbortedChunk(error instanceof Error ? error.message : 'Antigravity request was cancelled.')
        return
      }
      const code = typeof error?.code === 'string' ? error.code : 'INVALID_REQUEST'
      const message = error instanceof Error ? error.message : String(error)
      yield finishErrorChunk(code, message)
      return
    }

    const queue = createChunkQueue(), iterator = queue.iterate()
    // PTC-only or restricted tool presentations cannot accept native direct calls.
    // Never route an ACP observation to a similarly named filesystem/shell capability.
    const delivery = tools && reqOptions.tools?.some(t => t.name === RECEIPT)
      ? nativeTurn({agent,turn:context.turn,step:context.step}, signal, {model:reqOptions.model,level:reqOptions.reasoningEffort}, iterator) : undefined
    if (delivery) deliveries.set(sessionId, delivery)
    let nextIndex = 0
    let openBlock = null
    const trace = activity?.begin({ owner: sessionId, turn: context.turn, step: context.step })
    let hasMessageText = false
    let streamEnded = false
    let cancelReason = null
    let lastSavedResumeId
    let persistChain = Promise.resolve()

    const closeOpenBlock = () => {
      if (!openBlock) return
      const { index, type, text } = openBlock
      // Normalize clickable paths in the answer only; CLI thought text stays verbatim.
      queue.push({ type: 'block-end', index, block: { type, text: type === 'text' ? normalizeFileLinks(text) : text } })
      openBlock = null
    }

    function open(type, messageId) {
      if (openBlock && (openBlock.type !== type || (messageId != null && openBlock.messageId != null && messageId !== openBlock.messageId))) closeOpenBlock()
      if (!openBlock) {
        openBlock = { index: nextIndex++, type, text: '', messageId }
        queue.push({ type: 'block-start', index: openBlock.index, blockType: type })
      } else if (messageId != null) openBlock.messageId = messageId
      return openBlock
    }
    function appendDelta(type, delta, messageId) {
      if (streamEnded || cancelReason !== null || typeof delta !== 'string' || !delta) return
      if (type === 'text' && !hasMessageText && delta.trim()) hasMessageText = true
      const block = open(type, messageId)
      block.text += delta
      queue.push({ type: type === 'text' ? 'text-delta' : 'reasoning-delta', index: block.index, text: delta })
    }
    const onMessage = (text, id) => appendDelta('text', text, id)
    const onThought = (text, id) => appendDelta('reasoning', text, id)
    const onAction = (label, kind, meta) => {
      if (streamEnded || cancelReason !== null || kind !== 'tool') return
      // A tool status can arrive between two deltas of the same thought.
      const call = delivery?.observe(meta)
      if (call || (openBlock?.type === 'text' && openBlock.text)) closeOpenBlock()
      trace?.action(label, kind, meta)
      if (call) {
        queue.push({type:'acp-call', index:nextIndex, call})
        nextIndex = 0 // the following chunk belongs to the next native assistant step
      } else if (!delivery && nextIndex === 0) open('text') // anchor a tool-first turn for Desktop
    }

    const onSession = agyId => {
      if (!nonEmptyString(agyId) || agyId === lastSavedResumeId) return persistChain
      lastSavedResumeId = agyId
      persistChain = persistChain.then(() => persistResumeId(sessionId, agyId))
      return persistChain
    }

    let task
    try {
      task = start({
        subprocess,
        owner: sessionId,
        cwd,
        prompt,
        selection,
        ...(resumeId !== undefined ? { resumeId } : {}),
        onSession,
        onMessage,
        onThought,
        onAction,
        fullAccess: () => !disposed
          && !lifetimeSignal?.aborted
          && !signal.aborted
          && cancelReason === null
          && safeFullAccess(session),
      })
      if (!task || typeof task.cancel !== 'function' || typeof task.done?.then !== 'function') {
        throw directError('Antigravity runner returned an invalid task handle.', 'INTERNAL_ERROR')
      }
    } catch (error) {
      if (delivery) retire(sessionId)
      await trace?.finish('failed')
      const code = typeof error?.code === 'string' ? error.code : 'ACP_FAILED'
      const message = error instanceof Error ? error.message : String(error)
      yield finishErrorChunk(code, message)
      return
    }

    let cancelInvoked = false
    const cancelRun = reason => {
      if (cancelReason === null) cancelReason = reason
      if (cancelInvoked) return
      cancelInvoked = true
      delivery?.finishReceipts(reason === 'permission-revoked' ? reason : 'interrupted')
      try {
        task.cancel()
      } catch {
        // Task cancel is best-effort; `task.done` still settles the run.
      }
    }

    const onSignalAbort = () => { cancelRun('aborted') }
    const onLifetimeAbort = () => { cancelRun('disposed') }
    signal.addEventListener('abort', onSignalAbort, { once: true })
    lifetimeSignal?.addEventListener('abort', onLifetimeAbort, { once: true })

    const donePromise = Promise.resolve(task.done)
      .catch(error => ({ status: 'failed', detail: error instanceof Error ? error.message : String(error) }))

    const runEntry = { session, sessionId, cancel: cancelRun, done: donePromise }
    activeRuns.set(sessionId, runEntry)

    const settled = donePromise.then(async outcome => {
      delivery?.finishReceipts(outcome?.status === 'killed' ? 'interrupted' : 'unreported')
      if (outcome?.status === 'completed' && !hasMessageText && !(typeof outcome.result === 'string' && outcome.result.trim())) {
        outcome = { status: 'failed', code: 'EMPTY_RESPONSE', detail: 'Antigravity returned no answer text.' }
      }
      try {
        await persistChain
        if (outcome.status === 'completed' && !cancelReason && !signal.aborted) await setCursor(sessionId, handoff.through)
      } catch (e) { outcome = { status: 'failed', detail: `Antigravity conversation checkpoint: ${e.message}` } }
      const status = cancelReason || signal.aborted || !safeFullAccess(session) ? 'killed' : outcome?.status ?? 'failed'
      try { await trace?.finish(status) } catch (e) { ctx.logger?.warn(`Antigravity activity: ${e.message}`) }
      if (activeRuns.get(sessionId) === runEntry) activeRuns.delete(sessionId)
      streamEnded = true

      if (cancelReason === 'permission-revoked') {
        closeOpenBlock()
        queue.push(finishErrorChunk(
          'PERMISSION_REVOKED',
          'Antigravity stopped because DSH Full access is no longer active.',
        ))
      } else if (cancelReason === 'disposed' || disposed || lifetimeSignal?.aborted) {
        closeOpenBlock()
        queue.push(finishAbortedChunk('Antigravity plugin was disposed.'))
      } else if (!safeFullAccess(session)) {
        closeOpenBlock()
        queue.push(finishErrorChunk(
          'PERMISSION_REVOKED',
          'Antigravity stopped because DSH Full access is no longer active.',
        ))
      } else if (cancelReason === 'aborted' || signal.aborted || outcome?.status === 'killed') {
        closeOpenBlock()
        queue.push(finishAbortedChunk('Antigravity request was cancelled.'))
      } else if (outcome?.status === 'completed') {
        if (!hasMessageText) {
          streamEnded = false
          onMessage(outcome.result)
          streamEnded = true
        }
        closeOpenBlock()
        queue.push({ type: 'finish', reason: { kind: 'stop' } })
      } else {
        closeOpenBlock()
        const detail = nonEmptyString(outcome?.detail)
          ? outcome.detail
          : 'Antigravity failed to complete the request.'
        queue.push(finishErrorChunk(outcome?.code ?? 'ACP_FAILED', detail))
      }
      queue.end()
    }).finally(() => {
      signal.removeEventListener('abort', onSignalAbort)
      lifetimeSignal?.removeEventListener('abort', onLifetimeAbort)
    })
    runEntry.done = settled // unload waits for the durable activity and conversation checkpoint

    // Re-check abort/permission immediately in case a race fired during synchronous start().
    if (signal.aborted) cancelRun('aborted')
    else if (disposed || lifetimeSignal?.aborted) cancelRun('disposed')
    else if (!safeFullAccess(session)) cancelRun('permission-revoked')

    try {
      yield* (delivery ? delivery.part() : iterator)
      if (!delivery?.awaiting) await settled
    } finally {
      if (!streamEnded && !delivery?.awaiting) cancelRun('aborted')
    }
  }

  const adapter = {
    providerInfo(provider) {
      return { id: provider, name: providerName }
    },
    providerRetryPolicy() {
      return NO_RETRY_POLICY
    },
    imageRequestPricing() {
      return undefined
    },
    imageRequestTarget(_provider, _model, image) {
      return { width: image.width, height: image.height, maxBytes: image.bytes }
    },
    async listModels(provider) {
      if (provider !== providerId) {
        throw directError(`Antigravity adapter does not own provider "${provider}".`, 'NO_ADAPTER')
      }
      const snapshot = await loadCatalog()
      if (snapshot.models.length > 0) {
        return snapshot.models.map(model => ({
          provider,
          id: model.value,
          name: model.name,
          inputModalities: ['text', 'image'],
        }))
      }
      return snapshot.variants.map(variant => ({
        provider,
        id: variant.modelId,
        name: variant.name,
        inputModalities: ['text', 'image'],
      }))
    },
    async resolveModel(provider, model, signal) {
      if (provider !== providerId) {
        throw directError(`Antigravity adapter does not own provider "${provider}".`, 'NO_ADAPTER')
      }
      const { resolved } = await resolveCatalogEntry(model, signal)
      return resolved.info
    },
    async prepareCall(provider, model, signal) {
      if (provider !== providerId) {
        throw directError(`Antigravity adapter does not own provider "${provider}".`, 'NO_ADAPTER')
      }
      const { snapshot, resolved } = await resolveCatalogEntry(model, signal)
      return {
        model: resolved.info,
        stream: reqOptions => streamWithSnapshot(reqOptions, snapshot),
      }
    },
    stream(reqOptions) {
      return streamWithSnapshot(reqOptions, undefined)
    },
  }

  const offAdapter = llm.registerAdapter([providerId], adapter)

  const offPreStep = typeof ctx.on === 'function'
    ? ctx.on('agent/pre-step', async (payload, next) => {
      if (disposed || lifetimeSignal?.aborted || payload?.modelSelection?.provider !== providerId) {
        const id = payload?.agent?.id
        if (deliveries.has(id)) { activeRuns.get(id)?.cancel('aborted'); retire(id) }
        return next()
      }
      const decision = await next()
      if (!decision || decision.kind === 'reject') {
        if (payload?.agent?.id) clearBinding(payload.agent.id)
        return decision
      }
      const realUserMessages = Array.isArray(decision.messages)
        ? decision.messages.filter(isRealUserMessage)
        : []
      const continuing = deliveries.get(payload.agent?.id)
      if (continuing && !realUserMessages.length && continuing.agent === payload.agent && continuing.turn === payload.turn && continuing.step + 1 === payload.step && continuing.signal === payload.signal && continuing.awaiting && continuing.selection.model === payload.modelSelection.model && (payload.modelSelection.reasoningEffort === undefined || continuing.selection.level === payload.modelSelection.reasoningEffort)) {
        continuing.step = payload.step
        setBinding(payload.agent.id, {agent:payload.agent, session:payload.agent.session, turn:payload.turn, step:payload.step, signal:payload.signal, modelSelection:payload.modelSelection, continuation:continuing})
        return decision
      }
      if (continuing) { activeRuns.get(payload.agent.id)?.cancel('aborted'); retire(payload.agent.id) }
      if (realUserMessages.length === 0 || !hasUsableUserContent(realUserMessages)) {
        if (payload?.agent?.id) clearBinding(payload.agent.id)
        return { kind: 'reject' }
      }
      if (!payload.agent?.id || !payload.agent?.session || !payload.signal) {
        return { kind: 'reject' }
      }
      setBinding(payload.agent.id, {
        agent: payload.agent,
        session: payload.agent.session,
        sessionId: payload.agent.id,
        turn: payload.turn,
        step: payload.step,
        signal: payload.signal,
        modelSelection: { ...payload.modelSelection },
        userMessages: realUserMessages,
        messageIds: realUserMessages.map(m => m.id),
        consumed: false,
      })
      return decision
    })
    : undefined

  const offSessionEvent = typeof ctx.on === 'function'
    ? ctx.on('session/event', (session, event) => {
      if (!session || !event) return
      if (event.type === 'step/end' || event.type === 'turn/end') {
        if (event.type === 'turn/end' && deliveries.has(session.id)) { activeRuns.get(session.id)?.cancel('aborted'); retire(session.id) }
        const current = bindings.get(session.id)
        if (current && current.session === session) clearBinding(session.id, current)
        return
      }
      if (!isPermissionDowngradeEvent(event)) return
      activeRuns.get(session.id)?.cancel('permission-revoked')
      retire(session.id, 'permission-revoked')
      return dropConnection(session.id) // includes sessions currently idle
    })
    : undefined

  const offAgentDisposed = typeof ctx.on === 'function'
    ? ctx.on('agent/disposed', payload => {
      const agent = payload?.agent
      if (!agent) return
      clearBinding(agent.id)
      retire(agent.id)
      const entry = activeRuns.get(agent.id)
      if (entry) entry.cancel('disposed')
      return dropConnection(agent.id)
    })
    : undefined

  function dispose() {
    if (disposePromise) return disposePromise
    disposed = true
    disposePromise = (async () => {
      lifetimeSignal?.removeEventListener('abort', onLifetimeDispose)
      try { offPreStep?.() } catch {}
      try { offSessionEvent?.() } catch {}
      try { offAgentDisposed?.() } catch {}
      try { offAdapter?.() } catch {}
      offReceipts?.()
      for (const id of deliveries.keys()) retire(id)
      for (const sessionId of [...bindings.keys()]) clearBinding(sessionId)
      const runs = [...activeRuns.values()]
      for (const entry of runs) entry.cancel('disposed')
      await Promise.allSettled([...runs.map(entry => entry.done), closeConnections()])
    })()
    return disposePromise
  }

  const onLifetimeDispose = () => { void dispose() }
  if (lifetimeSignal) {
    if (lifetimeSignal.aborted) {
      void dispose()
    } else {
      lifetimeSignal.addEventListener('abort', onLifetimeDispose, { once: true })
    }
  }

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => dispose())
  }

  function refreshCatalog() {
    catalogGeneration += 1
    cachedCatalog = undefined
    cachedAt = 0
    inFlightCatalog = undefined
    ctx.emit?.('llm/models-updated', providerId)
  }

  return {
    providerId,
    providerName,
    adapter,
    refreshCatalog,
    dispose,
  }
}
