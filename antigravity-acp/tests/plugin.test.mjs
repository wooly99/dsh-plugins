import test from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough, Writable } from 'node:stream'
import { installBackground, lifecycle } from '../index.js'
import { createHistory } from '../history.js'

// A protocol peer over real NDJSON streams; no CLI, model, or profile writes.
function harness({ options, hold = false, earlyExit = false } = {}) {
  let tool, condition, dispose, onEvent, spec, hooks, terminated = 0
  const agent = { id: 'owner', session: { preset: 'danger-full-access', mode: 'danger-full-access' } }
  const events = [], incoming = []
  const prompted = Promise.withResolvers(), exited = Promise.withResolvers()
  const cwd = 'D:\\current-worktree', sessionId = 's1'
  const ctx = {
    tools: { register(t, { when }) { tool = t; condition = when } },
    jobs: { start(s) { spec = s; hooks = s.run({ id: 'antigravity-test', append(line, opts) { assert.deepEqual(opts, { channel: 'log' }); events.push(JSON.parse(line)) }, updateProgress() {} }); return 'antigravity-test' } },
    workingDirectory: { ensure: async () => cwd },
    permissionPresets: { current: s => s.preset, resolve: () => ({ approval: 'never' }) },
    sandboxPolicy: { resolve: ({ session }) => ({ mode: session.mode }) },
    effect(fn) { dispose = fn() }, on(_, fn) { onEvent = fn },
    subprocess: {
      resolveExecutable: async () => '/path/agy',
      spawn(args) {
        assert.deepEqual(args.argv, ['/path/agy', 'acp']); assert.equal(args.cwd, cwd)
        const stdout = new PassThrough()
        const send = msg => stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n')
        const respond = (id, result) => send({ id, result })
        const update = update => send({ method: 'session/update', params: { sessionId, update, extraWireField: 123 } })
        let promptId
        const finish = () => {
          update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'private reasoning' } })
          for (const text of ['结论', '！', '！']) update({ sessionUpdate: 'agent_message_chunk', messageId: 'answer', content: { type: 'text', text } })
          respond(promptId, { stopReason: 'end_turn' })
        }
        const stdin = new Writable({ write(data, _encoding, cb) {
          const m = JSON.parse(data); incoming.push(m)
          if (m.method === 'initialize') respond(m.id, { protocolVersion: 1, agentCapabilities: {}, authMethods: [] })
          if (m.method === 'session/new') { assert.deepEqual(m.params, { cwd, mcpServers: [] }); respond(m.id, { sessionId }) }
          if (m.method === 'session/prompt') {
            promptId = m.id; prompted.resolve()
            assert.deepEqual(m.params.prompt, [{ type: 'text', text: 'read only' }])
            update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'I will read it.' } })
            update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read file', status: 'pending' })
            if (earlyExit) { stdout.end(); exited.resolve({ exitCode: 3, signal: null }) }
            else if (options) send({ method: 'session/request_permission', id: 998, params: { sessionId, toolCall: { toolCallId: 't1' }, options } })
            else if (!hold) finish()
          }
          if (m.id === 998 && m.result) finish()
          cb()
        }, final(cb) { if (!hold) { stdout.end(); exited.resolve({ exitCode: 0, signal: null }) } cb() } })
        return { stdin, stdout, done: exited.promise, collected: {},
          terminate() { terminated++; stdout.end(); exited.resolve({ exitCode: 1, signal: null }) },
          async waitForExit() { if (hold && !terminated) return false; await exited.promise; return true },
        }
      },
    },
  }
  const snapshots = new Map()
  const history = createHistory({ get: key => snapshots.get(key), put: (key, value) => snapshots.set(key, value) }, console.error)
  installBackground(ctx, { ...lifecycle(ctx, () => {}), history, defaults: () => ({}) })
  return { agent, events, incoming, prompted: prompted.promise,
    visible: () => condition({ agent }),
    async start() { return tool.execute({ description: 'Test', prompt: 'read only' }, { agent, signal: new AbortController().signal, callId: 'nested', rootCallId: 'root' }) },
    dispose: () => dispose(), switchPreset: value => { agent.session.preset = value; onEvent(agent.session, { type: 'permission/preset', data: { preset: value } }) },
    get hooks() { return hooks }, get spec() { return spec }, get terminated() { return terminated },
  }
}

const option = kind => ({ kind, optionId: `id-${kind}`, name: 'localized label' })
for (const [kinds, selected] of [[['allow_once', 'allow_always'], 'allow_always'], [['reject_once', 'allow_once'], 'allow_once'], [['reject_always'], null]]) {
  test('permission decision and ordered observer-only output: ' + kinds, async () => {
    const h = harness({ options: kinds.map(option) })
    assert.ok(h.visible()); assert.equal(await h.start(), 'antigravity-test')
    assert.equal(h.spec.owner, h.agent.id); assert.deepEqual(h.spec.toolCall, { callId: 'nested', rootCallId: 'root' })
    assert.deepEqual(await h.hooks.done, { status: 'completed', result: '结论！！' })
    assert.deepEqual(h.events.map(e => e.params?.update?.sessionUpdate ?? e.method), ['agent_message_chunk', 'tool_call', 'session/request_permission', 'permission/decision', 'agent_thought_chunk', 'agent_message_chunk', 'agent_message_chunk', 'agent_message_chunk'])
    assert.ok(h.events.filter(e => e.method === 'session/update').every(e => e.params.extraWireField === 123))
    const outcome = selected ? { outcome: 'selected', optionId: `id-${selected}` } : { outcome: 'cancelled' }
    assert.deepEqual(h.events[3].outcome, outcome); assert.deepEqual(h.incoming.find(m => m.id === 998).result, { outcome })
    await h.dispose()
  })
}
for (const trigger of ['panel', 'downgrade', 'disable']) {
  test('in-flight cancellation: ' + trigger, async () => {
    const h = harness({ hold: true }); await h.start(); await h.prompted
    if (trigger === 'panel') { h.hooks.cancel(); h.hooks.cancel() }
    if (trigger === 'downgrade') h.switchPreset('workspace-write')
    if (trigger === 'disable') await h.dispose()
    assert.equal((await h.hooks.done).status, 'killed')
    assert.equal(h.terminated, 1)
    assert.deepEqual(h.incoming.filter(m => m.method === 'session/cancel').map(m => m.params), [{ sessionId: 's1' }])
  })
}
test('restricted and Auto sessions cannot start even a stale tool call', async () => {
  const h = harness()
  for (const [preset, mode] of [['auto', 'danger-full-access'], ['workspace-write', 'workspace-write'], ['danger-full-access', 'read-only']]) {
    Object.assign(h.agent.session, { preset, mode }); assert.equal(h.visible(), false)
    await assert.rejects(h.start(), /Full access/); assert.equal(h.spec, undefined)
  }
})
test('premature agent exit is not a successful empty answer', async () => {
  const h = harness({ earlyExit: true }); await h.start(); assert.equal((await h.hooks.done).status, 'failed')
})
