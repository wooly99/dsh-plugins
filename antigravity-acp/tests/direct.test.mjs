import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DIRECT_PROVIDER_ID, DIRECT_PROVIDER_NAME, installDirect } from '../direct.js'

const sha256Id = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

function makeCatalog(overrides = {}) {
  return {
    model: {
      currentValue: 'gemini-3-pro',
      options: [
        { value: 'gemini-3-pro', name: 'Gemini 3 Pro' },
        { value: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      ],
    },
    level: {
      currentValue: 'high',
      options: [
        { value: 'low', name: 'Low' },
        { value: 'high', name: 'High' },
      ],
    },
    variants: [
      { modelId: 'gemini-3-pro::low', name: 'Gemini 3 Pro (Low)' },
      { modelId: 'gemini-3-pro::high', name: 'Gemini 3 Pro (High)' },
      { modelId: 'claude-sonnet-4-6::low', name: 'Claude Sonnet 4.6 (Low)' },
      { modelId: 'claude-sonnet-4-6::high', name: 'Claude Sonnet 4.6 (High)' },
    ],
    ...overrides,
  }
}

/**
 * Offline DSH 0.2.2-rc.5 harness mirroring real LlmRuntime (including file-to-text
 * projection before adapter.stream), AgentRegistry (`ctx.agents.get` & `currentInitiator`),
 * `agent/pre-step` waterfall, `session/event`, `attachments`, and `workingDirectory`.
 */
function createDshHarness({
  catalog = makeCatalog(),
  getCatalogImpl,
  startImpl,
  resumeStore = new Map(),
  getResumeImpl,
  setResumeImpl,
  fullAccessInitial = true,
  cwd = 'D:\\workspace\\project',
  workingDirectoryEnsure,
  attachmentsImpl,
  fsService,
  directOptions = {},
} = {}) {
  const listeners = new Map()
  const effects = []
  const emitted = []
  const adapters = new Map()
  const agents = new Map()
  const startCalls = []
  let catalogCalls = 0
  let currentInitiator

  const addListener = (event, fn) => {
    if (!listeners.has(event)) listeners.set(event, [])
    listeners.get(event).push(fn)
    return () => {
      const list = listeners.get(event)
      if (!list) return
      const idx = list.indexOf(fn)
      if (idx !== -1) list.splice(idx, 1)
    }
  }

  const runWaterfall = (event, payload, innermost) => {
    const list = [...(listeners.get(event) ?? [])]
    const dispatch = idx => (idx >= list.length ? innermost() : list[idx](payload, () => dispatch(idx + 1)))
    return dispatch(0)
  }

  const emitEvent = (event, ...args) => {
    emitted.push({ event, args })
    for (const fn of [...(listeners.get(event) ?? [])]) fn(...args)
  }

  // Real DSH LlmRuntime projects FileBlocks into handle text before calling adapter.stream().
  const projectMessagesForAdapter = messages => messages.map(msg => {
    if (!Array.isArray(msg.content) || !msg.content.some(b => b?.type === 'file')) return msg
    return {
      ...msg,
      content: msg.content.map(block => (
        block.type === 'file'
          ? { type: 'text', text: `[File ${JSON.stringify(block.attachment.name)} (${block.attachment.bytes} bytes): projected handle]` }
          : block
      )),
    }
  })

  const llm = {
    registerAdapter(providers, adapter) {
      for (const p of providers) adapters.set(p, adapter)
      return () => {
        for (const p of providers) {
          if (adapters.get(p) === adapter) adapters.delete(p)
        }
      }
    },
    listProviders() {
      return [...adapters.entries()].map(([id, a]) => a.providerInfo(id))
    },
    async listModels(provider) {
      const adapter = adapters.get(provider)
      if (!adapter) throw new Error(`no adapter for ${provider}`)
      return adapter.listModels(provider)
    },
    async resolveModelInfo(provider, model, signal) {
      const adapter = adapters.get(provider)
      if (!adapter) throw new Error(`no adapter for ${provider}`)
      return adapter.resolveModel(provider, model, signal)
    },
    async prepareCall(config, signal) {
      const adapter = adapters.get(config.provider)
      if (!adapter) throw new Error(`no adapter for ${config.provider}`)
      const prepared = await adapter.prepareCall(config.provider, config.model, signal)
      const info = prepared.model
      const resolvedConfig = { ...config }
      if (info.reasoning) {
        const effective = resolvedConfig.reasoningEffort ?? info.reasoning.defaultEffort
        if (effective !== undefined) {
          if (!info.reasoning.efforts.some(e => e.id === effective)) {
            const err = new Error(`unsupported effort ${effective}`)
            err.code = 'UNSUPPORTED_REASONING_EFFORT'
            throw err
          }
          resolvedConfig.reasoningEffort = effective
        }
      } else if (resolvedConfig.reasoningEffort !== undefined) {
        const err = new Error(`model does not support effort ${resolvedConfig.reasoningEffort}`)
        err.code = 'UNSUPPORTED_REASONING_EFFORT'
        throw err
      }
      return {
        config: Object.freeze(resolvedConfig),
        retryPolicy: adapter.providerRetryPolicy(config.provider),
        inputModalities: info.inputModalities,
        stream(options) {
          const projected = { ...options, messages: projectMessagesForAdapter(options.messages) }
          return prepared.stream(projected)
        },
      }
    },
    stream(options) {
      const adapter = adapters.get(options.provider)
      if (!adapter) throw new Error(`no adapter for ${options.provider}`)
      const projected = { ...options, messages: projectMessagesForAdapter(options.messages) }
      return adapter.stream(projected)
    },
  }

  const imageStore = new Map()
  const fileStore = new Map()
  const fileHostPaths = new Map()

  const defaultAttachments = {
    async readImage(ref, signal) {
      signal?.throwIfAborted()
      const data = imageStore.get(ref.attachmentId)
      if (!data) {
        const err = new Error('Attachment object is missing.')
        err.code = 'ATTACHMENT_NOT_FOUND'
        throw err
      }
      return { ref, data }
    },
    async *readFileStream(ref, signal) {
      signal?.throwIfAborted()
      const data = fileStore.get(ref.attachmentId)
      if (!data) {
        const err = new Error('File attachment object is missing.')
        err.code = 'ATTACHMENT_NOT_FOUND'
        throw err
      }
      // Yield in small chunks to exercise streaming accumulation.
      const chunkSize = 16
      for (let i = 0; i < data.byteLength; i += chunkSize) {
        signal?.throwIfAborted()
        yield data.subarray(i, i + chunkSize)
      }
    },
    fileHostPath(ref) {
      return fileHostPaths.get(ref.attachmentId)
    },
  }

  const ctx = {
    llm,
    agents: {
      get: id => agents.get(id),
      currentInitiator: () => currentInitiator,
    },
    attachments: attachmentsImpl ?? defaultAttachments,
    workingDirectory: {
      ensure: workingDirectoryEnsure ?? (async (agent, signal) => {
        signal?.throwIfAborted()
        return agent.session.header.cwd
      }),
    },
    subprocess: { tag: 'fake-subprocess' },
    fs: fsService,
    logger: { warn() {} },
    get(name) { return this[name] },
    on: addListener,
    emit: emitEvent,
    effect(fn) { effects.push(fn()) },
  }

  const lifetime = new AbortController()
  const fullAccess = session => session?.preset === 'danger-full-access' && session?.mode === 'danger-full-access'

  const handle = installDirect(ctx, {
    getCatalog: async () => {
      catalogCalls += 1
      return getCatalogImpl ? getCatalogImpl(catalogCalls) : catalog
    },
    start: args => {
      startCalls.push(args)
      if (startImpl) return startImpl(args)
      let cancelled = false
      args.onSession?.('agy-default')
      args.onMessage?.('ok')
      return {
        done: Promise.resolve({ status: cancelled ? 'killed' : 'completed', result: 'ok' }),
        cancel() { cancelled = true },
      }
    },
    fullAccess,
    lifetimeSignal: lifetime.signal,
    // This suite isolates current-input admission/attachment conversion; the
    // actual transcript reader runs in history.test and the installed loop smoke.
    prepareHistory: async (_ctx, _owner, messages) => ({ messages, through: 0 }),
    getResume: getResumeImpl ?? (owner => resumeStore.get(owner)),
    setResume: setResumeImpl ?? (async (owner, id) => { resumeStore.set(owner, id) }),
    ...directOptions,
  })

  function createSession(id = 'session-1', { preset = fullAccessInitial ? 'danger-full-access' : 'workspace-write', mode = fullAccessInitial ? 'danger-full-access' : 'workspace-write', sessionCwd = cwd } = {}) {
    const session = { id, preset, mode, header: { id, cwd: sessionCwd } }
    const agent = { id, session }
    agents.set(id, agent)
    return agent
  }

  function addImage(bytes, { mediaType = 'image/png', name = 'shot.png', width = 100, height = 80 } = {}) {
    const buf = bytes instanceof Uint8Array ? bytes : Buffer.from(bytes)
    const ref = { attachmentId: sha256Id(buf), mediaType, bytes: buf.byteLength, width, height, name }
    imageStore.set(ref.attachmentId, buf)
    return ref
  }

  function addFile(bytes, { name = 'note.txt', hostPath } = {}) {
    const buf = bytes instanceof Uint8Array ? bytes : Buffer.from(bytes)
    const ref = { attachmentId: sha256Id(buf), name, bytes: buf.byteLength }
    fileStore.set(ref.attachmentId, buf)
    if (hostPath !== undefined) fileHostPaths.set(ref.attachmentId, hostPath)
    return ref
  }

  /**
   * Simulate one authentic DSH ReactLoopAgent step:
   * 1. `agent/pre-step` waterfall (with runtime-context & optional model-selection notice)
   * 2. `prepareCall`
   * 3. `stream` inside `withInitiator(agent)`
   * 4. `step/end` & `turn/end`
   */
  async function runAgentStep(agent, {
    claimed,
    priorMessages = [],
    modelSelection = { provider: DIRECT_PROVIDER_ID, model: 'gemini-3-pro' },
    tools = [{ name: 'bash', description: 'run shell', parameters: { type: 'object' } }],
    includeModelSwitchNotice = false,
    turn = 1,
    step = 1,
    controller = new AbortController(),
  }) {
    const prevInitiator = currentInitiator
    currentInitiator = agent
    try {
      const runtimeContext = {
        id: `ctx-${turn}-${step}`,
        role: 'user',
        source: { kind: 'runtime-context', form: 'snapshot', sections: [] },
        content: [{ type: 'text', text: 'Current working directory: ...' }],
      }
      const decision = await runWaterfall(
        'agent/pre-step',
        { agent, messages: claimed, turn, step, signal: controller.signal, modelSelection },
        async () => {
          const extra = [runtimeContext]
          if (includeModelSwitchNotice) {
            extra.push({
              id: `switch-${turn}-${step}`,
              role: 'user',
              source: { kind: 'model-selection', form: 'notice', summary: 'deepseek → antigravity' },
              content: [{ type: 'text', text: '[model changed]' }],
            })
          }
          return { kind: 'enter', messages: [...claimed, ...extra] }
        },
      )
      if (decision.kind === 'reject') {
        emitEvent('session/event', agent.session, { type: 'turn/end', data: { turn, reason: { kind: 'blocked' } } })
        return { rejected: true, chunks: [] }
      }

      const prepared = await llm.prepareCall({
        provider: modelSelection.provider,
        model: modelSelection.model,
        ...(modelSelection.reasoningEffort !== undefined ? { reasoningEffort: modelSelection.reasoningEffort } : {}),
      }, controller.signal)

      const requestMessages = [...priorMessages, ...decision.messages]
      const chunks = []
      const stream = prepared.stream({
        ...prepared.config,
        messages: requestMessages,
        tools,
        sessionId: agent.id,
        signal: controller.signal,
      })
      for await (const chunk of stream) {
        chunks.push(chunk)
      }
      emitEvent('session/event', agent.session, { type: 'step/end', data: { turn, step } })
      emitEvent('session/event', agent.session, { type: 'turn/end', data: { turn, reason: { kind: 'completed' } } })
      return { rejected: false, chunks, prepared }
    } finally {
      currentInitiator = prevInitiator
    }
  }

  return {
    ctx, llm, handle, lifetime, agents, adapters, startCalls, emitted, resumeStore,
    get catalogCalls() { return catalogCalls },
    setInitiator(agent) { currentInitiator = agent },
    createSession, addImage, addFile, runAgentStep, emitEvent,
    switchPermission(agent, { preset, mode, eventType = 'permission/preset' }) {
      if (preset !== undefined) agent.session.preset = preset
      if (mode !== undefined) agent.session.mode = mode
      emitEvent('session/event', agent.session, {
        type: eventType,
        data: eventType === 'sandbox/mode' ? { mode: agent.session.mode }
          : eventType === 'approval/policy' ? { policy: 'on-request' }
          : { preset: agent.session.preset },
      })
    },
    async disposeAll() {
      for (const cleanup of effects) await cleanup()
    },
  }
}

test('dynamic catalog: listModels, resolveModelInfo, coalescing, refresh, no retry policy', async () => {
  let version = 1
  const h = createDshHarness({
    getCatalogImpl: async () => {
      await Promise.resolve()
      return version === 1
        ? makeCatalog()
        : makeCatalog({
          model: { currentValue: 'gpt-x', options: [{ value: 'gpt-x', name: 'GPT X' }] },
          level: { currentValue: 'medium', options: [{ value: 'medium', name: 'Medium' }] },
          variants: [{ modelId: 'gpt-x::medium', name: 'GPT X (Medium)' }],
        })
    },
  })

  assert.deepEqual(h.llm.listProviders(), [{ id: DIRECT_PROVIDER_ID, name: DIRECT_PROVIDER_NAME }])

  // Mirrors buildModelCatalog: listModels followed by parallel resolveModelInfo calls.
  const models = await h.llm.listModels(DIRECT_PROVIDER_ID)
  assert.deepEqual(models, [
    { provider: DIRECT_PROVIDER_ID, id: 'gemini-3-pro', name: 'Gemini 3 Pro', inputModalities: ['text', 'image'] },
    { provider: DIRECT_PROVIDER_ID, id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', inputModalities: ['text', 'image'] },
  ])
  const resolved = await Promise.all(models.map(m => h.llm.resolveModelInfo(DIRECT_PROVIDER_ID, m.id)))
  assert.equal(h.catalogCalls, 1, 'coalesced within catalog TTL')
  assert.deepEqual(resolved[0], {
    provider: DIRECT_PROVIDER_ID,
    id: 'gemini-3-pro',
    name: 'Gemini 3 Pro',
    inputModalities: ['text', 'image'],
    reasoning: {
      efforts: [
        { id: 'low', name: 'Low' },
        { id: 'high', name: 'High' },
      ],
      defaultEffort: 'high',
    },
  })

  const prepared = await h.llm.prepareCall({ provider: DIRECT_PROVIDER_ID, model: 'gemini-3-pro' })
  assert.equal(prepared.config.reasoningEffort, 'high')
  assert.equal(prepared.retryPolicy.mode, 'normal')
  assert.equal(prepared.retryPolicy.maxRetries, 0)

  await assert.rejects(
    h.llm.resolveModelInfo(DIRECT_PROVIDER_ID, 'nonexistent-model'),
    err => err.code === 'UNKNOWN_MODEL',
  )
  await assert.rejects(
    h.llm.prepareCall({ provider: DIRECT_PROVIDER_ID, model: 'gemini-3-pro', reasoningEffort: 'ultra' }),
    err => err.code === 'UNSUPPORTED_REASONING_EFFORT',
  )

  version = 2
  h.handle.refreshCatalog()
  assert.ok(h.emitted.some(e => e.event === 'llm/models-updated' && e.args[0] === DIRECT_PROVIDER_ID))
  const refreshed = await h.llm.listModels(DIRECT_PROVIDER_ID)
  assert.deepEqual(refreshed.map(m => m.id), ['gpt-x'])

  await h.disposeAll()
})

test('catalog supports variants-only catalogs and rejects malformed catalogs without caching', async () => {
  let attempt = 0
  const h = createDshHarness({
    getCatalogImpl: async () => {
      attempt += 1
      if (attempt === 1) return { model: { options: [{ value: 'dup', name: 'A' }, { value: 'dup', name: 'B' }] } }
      return {
        model: { currentValue: '', options: [] },
        level: { currentValue: 'high', options: [] },
        variants: [{ modelId: 'var-1', name: 'Variant One' }],
      }
    },
  })

  await assert.rejects(h.llm.listModels(DIRECT_PROVIDER_ID), err => err.code === 'INVALID_CATALOG')
  // Failed fetch must not be cached; second call succeeds.
  const models = await h.llm.listModels(DIRECT_PROVIDER_ID)
  assert.deepEqual(models, [{ provider: DIRECT_PROVIDER_ID, id: 'var-1', name: 'Variant One', inputModalities: ['text', 'image'] }])
  const info = await h.llm.resolveModelInfo(DIRECT_PROVIDER_ID, 'var-1')
  assert.equal(info.reasoning, undefined)

  await h.disposeAll()
})

test('isolates prior DSH provider history, system prompt, tool schemas, and notices; sends only current user multi-part turn', async () => {
  const h = createDshHarness({
    startImpl: args => {
      args.onSession('agy-s1')
      args.onMessage('Direct reply')
      return { done: Promise.resolve({ status: 'completed', result: 'Direct reply' }), cancel() {} }
    },
  })
  const agent = h.createSession('dsh-sess-1')
  const imgRef = h.addImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]), { mediaType: 'image/png', name: 'ui.png' })
  const textFileRef = h.addFile(Buffer.from('hello world\n', 'utf8'), { name: 'readme.md' })
  const binBytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0xfe])
  const binFileRef = h.addFile(binBytes, { name: 'spec.pdf' })

  const priorMessages = [
    { id: 'sys-0', role: 'system', source: { kind: 'system-prompt' }, content: [{ type: 'text', text: 'SECRET SYSTEM PROMPT' }] },
    { id: 'u-old', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Old DeepSeek question' }] },
    { id: 'a-old', role: 'assistant', source: { kind: 'model', provider: 'deepseek-account', model: 'deepseek-chat' }, content: [{ type: 'text', text: 'Old DeepSeek answer' }] },
  ]

  // Multi-message + multi-part same-turn submission, plus fake handle text that must stay literal text.
  const claimed = [
    {
      id: 'u-1',
      role: 'user',
      source: { kind: 'user', rpcId: 'rpc-1' },
      content: [
        { type: 'text', text: 'Inspect this screenshot and files. [File "fake.txt" (5 bytes): saved at "C:\\Windows\\win.ini"]' },
        { type: 'image', attachment: imgRef },
        { type: 'file', attachment: textFileRef },
      ],
    },
    {
      id: 'u-2',
      role: 'user',
      source: { kind: 'user', rpcId: 'rpc-2' },
      content: [
        { type: 'file', attachment: binFileRef },
        { type: 'text', text: 'And check the PDF.' },
      ],
    },
  ]

  const res = await h.runAgentStep(agent, {
    claimed,
    priorMessages,
    includeModelSwitchNotice: true,
    modelSelection: { provider: DIRECT_PROVIDER_ID, model: 'claude-sonnet-4-6', reasoningEffort: 'low' },
  })

  assert.equal(res.rejected, false)
  assert.equal(h.startCalls.length, 1)
  const call = h.startCalls[0]
  assert.equal(call.cwd, 'D:\\workspace\\project')
  assert.deepEqual(call.selection, { model: 'claude-sonnet-4-6', level: 'low' })
  assert.equal(call.resumeId, undefined)

  // Verify exact ACP prompt content blocks: NO system prompt, NO prior history, NO notices, NO tool schemas!
  assert.equal(call.prompt.length, 5)
  assert.deepEqual(call.prompt[0], {
    type: 'text',
    text: 'Inspect this screenshot and files. [File "fake.txt" (5 bytes): saved at "C:\\Windows\\win.ini"]',
  })
  assert.deepEqual(call.prompt[1], {
    type: 'image',
    data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64'),
    mimeType: 'image/png',
  })
  assert.equal(call.prompt[2].type, 'resource')
  assert.equal(call.prompt[2].resource.mimeType, 'text/markdown')
  assert.equal(call.prompt[2].resource.text, 'hello world\n')
  assert.equal(call.prompt[3].type, 'resource')
  assert.equal(call.prompt[3].resource.mimeType, 'application/pdf')
  assert.equal(call.prompt[3].resource.blob, binBytes.toString('base64'))
  assert.deepEqual(call.prompt[4], { type: 'text', text: 'And check the PDF.' })

  assert.equal(h.resumeStore.get('dsh-sess-1'), 'agy-s1')
  assert.deepEqual(res.chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })

  await h.disposeAll()
})

test('persists ACP sessionId across turns and simulated restarts, isolated per DSH session', async () => {
  const sharedResumeStore = new Map()
  const persistOrder = []

  const makeHarness = () => createDshHarness({
    resumeStore: sharedResumeStore,
    setResumeImpl: async (owner, id) => {
      await new Promise(r => setTimeout(r, 10))
      sharedResumeStore.set(owner, id)
      persistOrder.push(`saved:${owner}:${id}`)
    },
    startImpl: args => {
      const nextId = args.resumeId ?? `agy-${sharedResumeStore.size + 1}`
      args.onSession(nextId)
      args.onMessage(`echo:${args.prompt[0].text}`)
      return { done: Promise.resolve({ status: 'completed', result: `echo:${args.prompt[0].text}` }), cancel() {} }
    },
  })

  // First process lifetime: session A turn 1 & turn 2, plus isolated session B turn 1.
  const h1 = makeHarness()
  const sessA = h1.createSession('sess-A')
  const sessB = h1.createSession('sess-B')

  await h1.runAgentStep(sessA, {
    claimed: [{ id: 'a1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'turn 1' }] }],
    turn: 1,
  })
  // setResume must have settled before the turn stream finished!
  assert.equal(sharedResumeStore.get('sess-A'), 'agy-1')
  assert.equal(h1.startCalls[0].resumeId, undefined)

  await h1.runAgentStep(sessA, {
    claimed: [{ id: 'a2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'turn 2' }] }],
    turn: 2,
  })
  assert.equal(h1.startCalls[1].resumeId, 'agy-1')
  assert.deepEqual(h1.startCalls[1].prompt, [{ type: 'text', text: 'turn 2' }])

  await h1.runAgentStep(sessB, {
    claimed: [{ id: 'b1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'other session' }] }],
    turn: 1,
  })
  assert.equal(h1.startCalls[2].resumeId, undefined)
  assert.equal(sharedResumeStore.get('sess-B'), 'agy-2')
  await h1.disposeAll()

  // Simulated DSH restart: fresh installDirect sharing the durable resumeStore.
  const h2 = makeHarness()
  const sessAResumed = h2.createSession('sess-A')
  await h2.runAgentStep(sessAResumed, {
    claimed: [{ id: 'a3', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'after restart' }] }],
    turn: 3,
  })
  assert.equal(h2.startCalls[0].resumeId, 'agy-1')
  assert.deepEqual(h2.startCalls[0].prompt, [{ type: 'text', text: 'after restart' }])
  await h2.disposeAll()
})

test('large files: uses verified resource_link when host file is verified, fails closed with explicit limit otherwise', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-direct-test-'))
  try {
    const bigBytes = Buffer.alloc(128, 0x41)
    const verifiedPath = join(dir, 'big.bin')
    await writeFile(verifiedPath, bigBytes)

    const h = createDshHarness({
      directOptions: { maxInlineFileBytes: 64, maxTotalInlineFileBytes: 64 },
      fsService: { processPathFromHostPath: p => p },
    })
    const agent = h.createSession('sess-large')

    // Case 1: oversized file WITH verified host path -> resource_link.
    const verifiedRef = h.addFile(bigBytes, { name: 'big.bin', hostPath: verifiedPath })
    const res1 = await h.runAgentStep(agent, {
      claimed: [{ id: 'f1', role: 'user', source: { kind: 'user' }, content: [{ type: 'file', attachment: verifiedRef }] }],
      turn: 1,
    })
    assert.deepEqual(res1.chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
    assert.deepEqual(h.startCalls[0].prompt, [{
      type: 'resource_link',
      uri: pathToFileURL(verifiedPath).href,
      name: 'big.bin',
      mimeType: 'application/octet-stream',
      size: 128,
    }])

    // Case 2: oversized file WITHOUT verified host path -> fails closed with explicit limit, never starts AGY.
    const unbackedRef = h.addFile(Buffer.alloc(128, 0x42), { name: 'huge.zip' })
    const res2 = await h.runAgentStep(agent, {
      claimed: [{ id: 'f2', role: 'user', source: { kind: 'user' }, content: [{ type: 'file', attachment: unbackedRef }] }],
      turn: 2,
    })
    assert.equal(h.startCalls.length, 1, 'AGY must not start for unbacked oversized file')
    assert.equal(res2.chunks.at(-1).reason.kind, 'error')
    assert.match(res2.chunks.at(-1).reason.failure.message, /exceeds the per-file inline limit of 64 bytes/)

    // Case 3: oversized file whose host path points to wrong size -> fails closed!
    const wrongSizePath = join(dir, 'wrong.bin')
    await writeFile(wrongSizePath, Buffer.alloc(10, 0x43))
    const mismatchedRef = h.addFile(Buffer.alloc(128, 0x44), { name: 'wrong.bin', hostPath: wrongSizePath })
    const res3 = await h.runAgentStep(agent, {
      claimed: [{ id: 'f3', role: 'user', source: { kind: 'user' }, content: [{ type: 'file', attachment: mismatchedRef }] }],
      turn: 3,
    })
    assert.equal(h.startCalls.length, 1)
    assert.equal(res3.chunks.at(-1).reason.kind, 'error')

    await h.disposeAll()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('unresolvable, offloaded, corrupt, or unsupported attachments fail closed and are never silently skipped', async () => {
  const h = createDshHarness()
  const agent = h.createSession('sess-fail-closed')
  const validImg = h.addImage(Buffer.from([1, 2, 3, 4]), { mediaType: 'image/png', name: 'ok.png' })

  const cases = [
    {
      name: 'offloaded image',
      content: [{ type: 'text', text: 'see image' }, { type: 'image', attachment: validImg, offloaded: true }],
      match: /offloaded/,
    },
    {
      name: 'missing image object',
      content: [{
        type: 'image',
        attachment: { attachmentId: sha256Id(Buffer.from('missing')), mediaType: 'image/png', bytes: 7, width: 10, height: 10 },
      }],
      match: /Failed to read verified image/,
    },
    {
      name: 'missing file object',
      content: [{
        type: 'file',
        attachment: { attachmentId: sha256Id(Buffer.from('no-such-file')), name: 'gone.txt', bytes: 12 },
      }],
      match: /Failed to read verified file/,
    },
    {
      name: 'invalid file ref name with path traversal',
      content: [{
        type: 'file',
        attachment: { attachmentId: sha256Id(Buffer.from('x')), name: '../evil.txt', bytes: 1 },
      }],
      match: /invalid display name/i,
    },
    {
      name: 'unsupported content block type',
      content: [{ type: 'audio', data: 'AAAA' }],
      match: /Unsupported user content block type "audio"/,
    },
  ]

  let turn = 1
  for (const tc of cases) {
    const res = await h.runAgentStep(agent, {
      claimed: [{ id: `u-${turn}`, role: 'user', source: { kind: 'user' }, content: tc.content }],
      turn: turn++,
    })
    assert.equal(h.startCalls.length, 0, `${tc.name}: AGY must never start`)
    const finish = res.chunks.at(-1)
    assert.equal(finish.type, 'finish', tc.name)
    assert.equal(finish.reason.kind, 'error', tc.name)
    assert.match(finish.reason.failure.message, tc.match, tc.name)
  }

  await h.disposeAll()
})

test('rejects auxiliary calls (session-title, system one-shot, forged session, wrong initiator) and automatic notifications', async () => {
  const h = createDshHarness()
  const agent = h.createSession('sess-guard')
  const otherAgent = h.createSession('sess-other')

  // 1. Automatic notifications arriving at agent/pre-step MUST be rejected before opening a step.
  for (const source of [
    { kind: 'jobs', form: 'notice', summary: 'Background job finished' },
    { kind: 'schedule', form: 'notice', summary: 'Cron fired' },
    { kind: 'subagent', form: 'relay' },
    { kind: 'working-directory' },
    { kind: 'model-selection', form: 'notice', summary: 'switch' },
    { kind: 'retry', rpcId: 'retry-1' },
  ]) {
    const res = await h.runAgentStep(agent, {
      claimed: [{
        id: `auto-${source.kind}`,
        role: 'user',
        source,
        content: source.kind === 'retry' ? [] : [{ type: 'text', text: 'automated event' }],
      }],
    })
    assert.equal(res.rejected, true, `auto source "${source.kind}" must be rejected`)
  }
  assert.equal(h.startCalls.length, 0)

  // 2. Auxiliary session-title call directly hitting ctx.llm.stream (even with valid sessionId).
  const collect = async iterable => {
    const out = []
    for await (const c of iterable) out.push(c)
    return out
  }

  const titleChunks = await collect(h.llm.stream({
    provider: DIRECT_PROVIDER_ID,
    model: 'gemini-3-pro',
    purpose: 'session-title',
    system: 'Summarize a short title',
    sessionId: agent.id,
    signal: new AbortController().signal,
    messages: [{ id: 't1', role: 'user', source: { kind: 'dsh-session-title-llm' }, content: [{ type: 'text', text: 'hi' }] }],
  }))
  assert.equal(titleChunks.at(-1).reason.kind, 'error')
  assert.match(titleChunks.at(-1).reason.failure.message, /auxiliary request purpose/)

  // 3. One-shot call with explicit `system` prompt (no purpose).
  const oneshotChunks = await collect(h.llm.stream({
    provider: DIRECT_PROVIDER_ID,
    model: 'gemini-3-pro',
    system: 'Be helpful',
    sessionId: agent.id,
    signal: new AbortController().signal,
    messages: [{ id: 'o1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  }))
  assert.equal(oneshotChunks.at(-1).reason.kind, 'error')
  assert.match(oneshotChunks.at(-1).reason.failure.message, /explicit system prompt/)

  // 4. Forged/unknown sessionId.
  const forgedChunks = await collect(h.llm.stream({
    provider: DIRECT_PROVIDER_ID,
    model: 'gemini-3-pro',
    sessionId: 'forged-session',
    signal: new AbortController().signal,
    messages: [{ id: 'x1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  }))
  assert.equal(forgedChunks.at(-1).reason.kind, 'error')
  assert.match(forgedChunks.at(-1).reason.failure.message, /no live Agent/)

  // 5. Wrong initiator even with valid live sessionId.
  h.setInitiator(otherAgent)
  const wrongInitChunks = await collect(h.llm.stream({
    provider: DIRECT_PROVIDER_ID,
    model: 'gemini-3-pro',
    sessionId: agent.id,
    signal: new AbortController().signal,
    messages: [{ id: 'x2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  }))
  h.setInitiator(undefined)
  assert.equal(wrongInitChunks.at(-1).reason.kind, 'error')
  assert.match(wrongInitChunks.at(-1).reason.failure.message, /owning DSH Agent turn/)

  // 6. Direct stream without prior agent/pre-step binding even under matching initiator.
  h.setInitiator(agent)
  const unboundChunks = await collect(h.llm.stream({
    provider: DIRECT_PROVIDER_ID,
    model: 'gemini-3-pro',
    sessionId: agent.id,
    signal: new AbortController().signal,
    messages: [{ id: 'x3', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  }))
  h.setInitiator(undefined)
  assert.equal(unboundChunks.at(-1).reason.kind, 'error')
  assert.match(unboundChunks.at(-1).reason.failure.message, /active DSH turn/)

  assert.equal(h.startCalls.length, 0, 'AGY must never have been started')
  await h.disposeAll()
})

test('Full access gate: refuses non-Full-access sessions and cancels mid-flight on permission downgrade', async () => {
  // Part A: non-Full-access refuses before start.
  const h1 = createDshHarness({ fullAccessInitial: false })
  const restricted = h1.createSession('sess-restricted', { preset: 'workspace-write', mode: 'workspace-write' })
  const resRestricted = await h1.runAgentStep(restricted, {
    claimed: [{ id: 'r1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'run' }] }],
  })
  assert.equal(h1.startCalls.length, 0)
  assert.equal(resRestricted.chunks.at(-1).reason.kind, 'error')
  assert.equal(resRestricted.chunks.at(-1).reason.failure.code, 'PERMISSION_DENIED')

  // Part B: permission downgraded during async workingDirectory.ensure -> never starts AGY!
  let downgradeDuringCwd
  const h2 = createDshHarness({
    workingDirectoryEnsure: async agent => {
      agent.session.mode = 'read-only'
      downgradeDuringCwd = true
      return agent.session.header.cwd
    },
  })
  const racingAgent = h2.createSession('sess-race')
  const resRace = await h2.runAgentStep(racingAgent, {
    claimed: [{ id: 'r2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'run' }] }],
  })
  assert.equal(downgradeDuringCwd, true)
  assert.equal(h2.startCalls.length, 0)
  assert.equal(resRace.chunks.at(-1).reason.failure.code, 'PERMISSION_DENIED')

  // Part C: mid-flight permission downgrade cancels running ACP task immediately.
  const started = Promise.withResolvers()
  const finished = Promise.withResolvers()
  let cancelCount = 0
  let liveFullAccessFn
  const h3 = createDshHarness({
    startImpl: args => {
      liveFullAccessFn = args.fullAccess
      args.onAction('Running analysis')
      started.resolve()
      return {
        done: finished.promise,
        cancel() {
          cancelCount += 1
          finished.resolve({ status: 'killed' })
        },
      }
    },
  })
  const liveAgent = h3.createSession('sess-live')
  const runPromise = h3.runAgentStep(liveAgent, {
    claimed: [{ id: 'r3', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'long task' }] }],
  })
  await started.promise
  assert.equal(liveFullAccessFn(), true)
  h3.switchPermission(liveAgent, { preset: 'workspace-write', mode: 'workspace-write' })
  assert.equal(liveFullAccessFn(), false)
  const resLive = await runPromise
  assert.equal(cancelCount, 1)
  assert.equal(resLive.chunks.at(-1).reason.kind, 'error')
  assert.equal(resLive.chunks.at(-1).reason.failure.code, 'PERMISSION_REVOKED')

  await h1.disposeAll()
  await h2.disposeAll()
  await h3.disposeAll()
})

test('mid-flight cancellation via user Stop signal and lifetimeSignal/dispose', async () => {
  for (const trigger of ['user-abort', 'lifetime-dispose']) {
    const started = Promise.withResolvers()
    const finished = Promise.withResolvers()
    let cancelCount = 0
    const h = createDshHarness({
      startImpl: args => {
        args.onAction('Working...')
        started.resolve()
        return {
          done: finished.promise,
          cancel() {
            cancelCount += 1
            finished.resolve({ status: 'killed' })
          },
        }
      },
    })
    const agent = h.createSession(`sess-${trigger}`)
    const controller = new AbortController()
    const runPromise = h.runAgentStep(agent, {
      claimed: [{ id: `c-${trigger}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'go' }] }],
      controller,
    })
    await started.promise
    if (trigger === 'user-abort') controller.abort({ kind: 'user' })
    else h.lifetime.abort(new Error('plugin unloaded'))
    const res = await runPromise
    assert.equal(cancelCount, 1, trigger)
    assert.equal(res.chunks.at(-1).reason.kind, 'aborted', trigger)
    assert.equal(res.chunks.at(-1).reason.failure.code, 'ABORTED', trigger)
    if (trigger === 'lifetime-dispose') {
      assert.equal(h.adapters.has(DIRECT_PROVIDER_ID), false, 'adapter unregistered on dispose')
    }
    await h.disposeAll()
  }
})

test('direct output contains only the answer; real actions use the turn-scoped activity view', async () => {
  const actions = [], statuses = [], owners = []
  const h = createDshHarness({
    directOptions: { activity: { begin(keys) { owners.push(keys); return { action: (...a) => actions.push(a), finish: s => statuses.push(s) } } } },
    startImpl: args => {
      args.onAction('正在连接 Antigravity', 'phase')
      args.onAction('等待 Antigravity 更新', 'status')
      args.onAction('Read file: package.json', 'tool')
      args.onAction('Read file: package.json', 'tool') // consecutive duplicate ignored
      args.onAction('Run tests:\nnpm test', 'tool')
      args.onAction('正在回复', 'message') // reply-phase status suppressed when message deltas arrive
      args.onMessage('All ')
      args.onMessage('passed.')
      return { done: Promise.resolve({ status: 'completed', result: 'All passed.' }), cancel() {} }
    },
  })
  const agent = h.createSession('sess-stream')
  const res = await h.runAgentStep(agent, {
    claimed: [{ id: 's1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'check tests' }] }],
  })

  // Non-reasoning text MUST NEVER be emitted as reasoning chunks or reasoning blocks!
  assert.equal(res.chunks.some(c => c.type === 'reasoning-delta'), false)
  assert.equal(res.chunks.some(c => c.type === 'block-start' && c.blockType === 'reasoning'), false)
  assert.equal(res.chunks.some(c => c.type === 'block-end' && c.block?.type === 'reasoning'), false)

  const endedBlocks = res.chunks.filter(c => c.type === 'block-end').map(c => c.block)
  assert.deepEqual(endedBlocks, [{ type: 'text', text: 'All passed.' }])
  assert.equal(owners[0].owner, agent.id)
  assert.deepEqual(statuses, ['completed'])
  assert.ok(actions.length > 0 && actions.every(a => a[1] === 'tool'))
  assert.deepEqual(res.chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })

  await h.disposeAll()
})

test('streams native reasoning and answer blocks in order without mixing either into tool activity', async () => {
  const label = '[report](file:///D:/report.md)', actions = []
  const h = createDshHarness({
    directOptions: { activity: { begin: () => ({ action: (_, kind) => actions.push(kind), finish() {} }) } },
    startImpl({ onThought, onMessage, onAction }) {
      onThought('Checking ', 's1'); onAction('Read report', 'tool'); onThought(label, 's1')
      onMessage('Interim reply')
      onThought('Verifying', 's2'); onMessage('Done.')
      return { done: Promise.resolve({ status: 'completed', result: 'Done.' }), cancel() {} }
    },
  })
  const { chunks } = await h.runAgentStep(h.createSession(), { claimed: [
    { id: 'u', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'check' }] },
  ] })
  assert.deepEqual(chunks.filter(c => c.type.endsWith('-delta')).map(c => [c.type,c.index,c.text]), [
    ['reasoning-delta',0,'Checking '], ['reasoning-delta',0,label], ['text-delta',1,'Interim reply'], ['reasoning-delta',2,'Verifying'], ['text-delta',3,'Done.'],
  ])
  assert.deepEqual(chunks.filter(c => c.type === 'block-end').map(c => [c.block.type,c.block.text]), [
    ['reasoning','Checking '+label], ['text','Interim reply'], ['reasoning','Verifying'], ['text','Done.'],
  ])
  assert.deepEqual(actions, ['tool'])
  await h.disposeAll()
})

test('supports per-model levelsByModel and awaits onSession persistence', async () => {
  let persistedBeforePrompt = false
  const store = new Map()
  const h = createDshHarness({
    catalog: makeCatalog({
      levelsByModel: {
        'gemini-3-pro': { currentValue: 'high', options: [{ value: 'low', name: 'Low' }, { value: 'high', name: 'High' }] },
        'claude-sonnet-4-6': { currentValue: '', options: [] },
      },
    }),
    resumeStore: store,
    setResumeImpl: async (owner, id) => {
      await new Promise(r => setTimeout(r, 15))
      store.set(owner, id)
    },
    startImpl: args => ({
      done: (async () => {
        await args.onSession('agy-awaited')
        persistedBeforePrompt = store.get('sess-per-model') === 'agy-awaited'
        args.onMessage('ok')
        return { status: 'completed', result: 'ok' }
      })(),
      cancel() {},
    }),
  })

  const gemini = await h.llm.resolveModelInfo(DIRECT_PROVIDER_ID, 'gemini-3-pro')
  assert.equal(gemini.reasoning.defaultEffort, 'high')
  assert.deepEqual(gemini.reasoning.efforts.map(e => e.id), ['low', 'high'])

  const claude = await h.llm.resolveModelInfo(DIRECT_PROVIDER_ID, 'claude-sonnet-4-6')
  assert.equal(claude.reasoning, undefined)
  await assert.rejects(
    h.llm.prepareCall({ provider: DIRECT_PROVIDER_ID, model: 'claude-sonnet-4-6', reasoningEffort: 'high' }),
    err => err.code === 'UNSUPPORTED_REASONING_EFFORT',
  )

  const agent = h.createSession('sess-per-model')
  await h.runAgentStep(agent, {
    claimed: [{ id: 'pm-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] }],
    modelSelection: { provider: DIRECT_PROVIDER_ID, model: 'claude-sonnet-4-6' },
  })
  assert.equal(persistedBeforePrompt, true)
  assert.deepEqual(h.startCalls[0].selection, { model: 'claude-sonnet-4-6', level: undefined })

  await h.disposeAll()
})

test('handles result-only completion, empty completion, and ACP failure truthfully', async () => {
  // 1. Result-only completion (no onMessage deltas).
  const h1 = createDshHarness({
    startImpl: () => ({ done: Promise.resolve({ status: 'completed', result: 'Final summary' }), cancel() {} }),
  })
  const r1 = await h1.runAgentStep(h1.createSession('s1'), {
    claimed: [{ id: 'm1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  })
  assert.deepEqual(r1.chunks.filter(c => c.type === 'block-end').map(c => c.block), [{ type: 'text', text: 'Final summary' }])
  assert.deepEqual(r1.chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })

  // 2. Even genuine reasoning is not an answer: keep it separate, then report EMPTY_RESPONSE.
  const h2 = createDshHarness({
    startImpl({onThought}) { onThought('Still checking.'); return { done: Promise.resolve({ status: 'completed', result: '' }), cancel() {} } },
  })
  const r2 = await h2.runAgentStep(h2.createSession('s2'), {
    claimed: [{ id: 'm2', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  })
  assert.deepEqual(r2.chunks.filter(c => c.type === 'block-end').map(c => c.block), [{type:'reasoning', text:'Still checking.'}])
  assert.equal(r2.chunks.at(-1).reason.kind, 'error')
  assert.equal(r2.chunks.at(-1).reason.failure.code, 'EMPTY_RESPONSE')

  // 3. ACP failure -> ACP_FAILED error with detail (never fabricated stop).
  const h3 = createDshHarness({
    startImpl: () => ({ done: Promise.resolve({ status: 'failed', detail: 'agy exited with code 2' }), cancel() {} }),
  })
  const r3 = await h3.runAgentStep(h3.createSession('s3'), {
    claimed: [{ id: 'm3', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }],
  })
  assert.equal(r3.chunks.at(-1).reason.kind, 'error')
  assert.equal(r3.chunks.at(-1).reason.failure.code, 'ACP_FAILED')
  assert.equal(r3.chunks.at(-1).reason.failure.message, 'agy exited with code 2')

  await h1.disposeAll()
  await h2.disposeAll()
  await h3.disposeAll()
})
