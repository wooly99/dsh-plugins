import test from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough, Writable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { createWarmBridge } from '../warm-bridge.js'
import { startAntigravity } from '../runner.js'

const selectOpt = (id, currentValue, values) => ({
  id,
  currentValue,
  type: 'select',
  options: values.map(value => ({ value, name: value.toUpperCase() })),
})

function createMockSubprocess(behavior = {}) {
  const spawns = []
  let seq = 0

  const subprocess = {
    async resolveExecutable() { return '/mock/agy' },
    spawn(args) {
      const idx = ++seq
      const stdout = new PassThrough()
      const exited = Promise.withResolvers()
      const incoming = []
      let currentModel = behavior.initialModel ?? 'm1'
      let currentLevel = behavior.initialLevel ?? 'low'
      let sessionId = behavior.sessionId?.(idx) ?? `acp-${idx}`
      let promptCount = 0
      let closed = false
      let terminated = 0
      let holdPrompt = false
      let pendingPromptId = null

      const send = msg => { if (!stdout.writableEnded) stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n') }
      const respond = (id, result) => send({ id, result })
      const update = u => send({ method: 'session/update', params: { sessionId, update: u } })
      const configOptions = () => {
        const levels = currentModel === 'm2' ? ['low', 'high'] : ['low', 'medium', 'high']
        if (!levels.includes(currentLevel)) currentLevel = levels[0]
        return [selectOpt('model', currentModel, ['m1', 'm2']), selectOpt('thought_level', currentLevel, levels)]
      }

      const proc = {
        idx,
        cwd: args.cwd,
        incoming,
        get closed() { return closed },
        get terminated() { return terminated },
        get promptCount() { return promptCount },
        send,
        update,
        crash(code = 1) {
          if (closed) return
          closed = true
          stdout.end()
          exited.resolve({ exitCode: code, signal: null })
        },
        finishHeld(reply = 'done') {
          if (pendingPromptId == null) return
          const id = pendingPromptId
          pendingPromptId = null
          update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } })
          respond(id, { stopReason: 'end_turn' })
        },
      }

      const stdin = new Writable({
        write(chunk, _enc, cb) {
          for (const line of String(chunk).split('\n').filter(Boolean)) {
            const m = JSON.parse(line)
            incoming.push(m)
            behavior.onIncoming?.(m)
            if (m.method === 'initialize') {
              respond(m.id, { protocolVersion: 1, agentCapabilities: {}, authMethods: [] })
            } else if (m.method === 'session/new') {
              respond(m.id, { sessionId, configOptions: configOptions() })
            } else if (m.method === 'session/resume') {
              sessionId = m.params.sessionId
              respond(m.id, { configOptions: configOptions() })
            } else if (m.method === 'session/set_config_option') {
              const { configId, value } = m.params
              if (behavior.rejectConfig?.(configId, value, proc)) {
                respond(m.id, { configOptions: configOptions() })
              } else {
                if (configId === 'model') currentModel = value
                if (configId === 'thought_level') currentLevel = value
                respond(m.id, { configOptions: configOptions() })
              }
            } else if (m.method === 'session/prompt') {
              promptCount++
              const hook = behavior.onPrompt?.({ m, proc, promptCount, send, respond, update })
              if (hook === 'hold') {
                holdPrompt = true
                pendingPromptId = m.id
              } else if (hook !== 'handled') {
                const text = m.params.prompt.map(b => b.text ?? '').join('')
                update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `p${idx}:t${promptCount}:${currentModel}/${currentLevel}:${text}` } })
                respond(m.id, { stopReason: 'end_turn' })
              }
            }
          }
          cb()
        },
        final(cb) {
          if (!holdPrompt && !closed) {
            closed = true
            stdout.end()
            exited.resolve({ exitCode: 0, signal: null })
          }
          cb()
        },
      })

      spawns.push(proc)
      return {
        stdin,
        stdout,
        done: exited.promise,
        terminate() {
          terminated++
          if (!closed) {
            closed = true
            stdout.end()
            exited.resolve({ exitCode: 1, signal: null })
          }
        },
        async waitForExit() {
          if (holdPrompt && !terminated && !closed) return false
          await exited.promise
          return true
        },
      }
    },
  }

  return { subprocess, spawns }
}

const noopJob = { append() {}, updateProgress() {} }

test('two consecutive turns reuse one process and skip initialize/new/resume; no pre-warming', async () => {
  const { subprocess, spawns } = createMockSubprocess()
  const bridge = createWarmBridge({ idleMs: 60_000 })
  assert.equal(spawns.length, 0) // no pre-warming

  let sessionId
  const t1 = bridge.start({
    owner: 'conv-1',
    subprocess,
    cwd: 'D:\\ws-a',
    prompt: 'hello',
    job: noopJob,
    fullAccess: () => true,
    selection: { model: 'm1', level: 'low' },
    onSession: id => { sessionId = id },
  })
  const r1 = await t1.done
  assert.deepEqual(r1, { status: 'completed', result: 'p1:t1:m1/low:hello' })
  assert.equal(sessionId, 'acp-1')
  assert.equal(spawns.length, 1)
  assert.equal(spawns[0].closed, false)

  const t2 = bridge.start({
    owner: 'conv-1',
    subprocess,
    cwd: 'D:\\ws-a',
    prompt: 'world',
    resumeId: sessionId,
    job: noopJob,
    fullAccess: () => true,
    selection: { model: 'm1', level: 'low' },
  })
  const r2 = await t2.done
  assert.deepEqual(r2, { status: 'completed', result: 'p1:t2:m1/low:world' })
  assert.equal(spawns.length, 1)
  const methods = spawns[0].incoming.map(m => m.method)
  assert.deepEqual(methods, ['initialize', 'session/new', 'session/prompt', 'session/prompt'])

  await bridge.close()
  assert.equal(spawns[0].closed, true)
  const afterClose = await bridge.start({ owner: 'conv-1', subprocess, cwd: 'D:\\ws-a', prompt: 'nope', job: noopJob, fullAccess: () => true }).done
  assert.equal(afterClose.status, 'failed')
  assert.equal(spawns.length, 1)
})

test('owners are strictly isolated and dropping one does not affect another', async () => {
  const { subprocess, spawns } = createMockSubprocess()
  const bridge = createWarmBridge({ idleMs: 60_000 })

  const rA1 = await bridge.start({ owner: 'owner-a', subprocess, cwd: 'D:\\shared', prompt: 'a1', job: noopJob, fullAccess: () => true }).done
  const rB1 = await bridge.start({ owner: 'owner-b', subprocess, cwd: 'D:\\shared', prompt: 'b1', job: noopJob, fullAccess: () => true }).done
  assert.equal(rA1.status, 'completed')
  assert.equal(rB1.status, 'completed')
  assert.equal(spawns.length, 2)

  await bridge.drop('owner-a')
  assert.equal(spawns[0].closed, true)
  assert.equal(spawns[1].closed, false)

  // owner-b still reuses its warm process
  const rB2 = await bridge.start({ owner: 'owner-b', subprocess, cwd: 'D:\\shared', prompt: 'b2', resumeId: 'acp-2', job: noopJob, fullAccess: () => true }).done
  assert.equal(rB2.result, 'p2:t2:m1/low:b2')
  assert.equal(spawns.length, 2)

  await bridge.close()
  assert.equal(spawns[1].closed, true)
})

test('model and thinking level changes are confirmed in real time on warm reuse; unconfirmed destroys bridge', async () => {
  let rejectNext = false
  const { subprocess, spawns } = createMockSubprocess({
    rejectConfig: () => rejectNext,
  })
  const bridge = createWarmBridge({ idleMs: 60_000 })
  const configs = []

  await bridge.start({
    owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't1', job: noopJob,
    fullAccess: () => true, selection: { model: 'm1', level: 'low' }, onConfig: c => configs.push(c),
  }).done
  assert.deepEqual(configs.at(-1), { model: 'M1', level: 'LOW' })

  const r2 = await bridge.start({
    owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't2', resumeId: 'acp-1', job: noopJob,
    fullAccess: () => true, selection: { model: 'm2', level: 'high' }, onConfig: c => configs.push(c),
  }).done
  assert.equal(r2.result, 'p1:t2:m2/high:t2')
  assert.deepEqual(configs.at(-1), { model: 'M2', level: 'HIGH' })
  assert.equal(spawns.length, 1)
  assert.deepEqual(
    spawns[0].incoming.filter(m => m.method === 'session/set_config_option').map(m => [m.params.configId, m.params.value]),
    [['model', 'm2'], ['thought_level', 'high']],
  )

  // Unconfirmed config change must fail before prompting and destroy warm process
  rejectNext = true
  const r3 = await bridge.start({
    owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't3', resumeId: 'acp-1', job: noopJob,
    fullAccess: () => true, selection: { model: 'm1', level: 'low' },
  }).done
  assert.equal(r3.status, 'failed')
  assert.match(r3.detail, /did not confirm/)
  assert.equal(spawns[0].promptCount, 2) // prompt was never sent
  assert.equal(spawns[0].closed, true)

  await bridge.close()
})

test('rebuilds on cwd change, resumeId change/omission, idle eviction, and idle process exit', async () => {
  const { subprocess, spawns } = createMockSubprocess()
  const bridge = createWarmBridge({ idleMs: 40 })

  // Turn 1 -> spawns[0]
  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws1', prompt: '1', job: noopJob, fullAccess: () => true }).done
  assert.equal(spawns.length, 1)

  // Different cwd -> destroys spawns[0], creates spawns[1]
  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws2', prompt: '2', resumeId: 'acp-1', job: noopJob, fullAccess: () => true }).done
  assert.equal(spawns.length, 2)
  assert.equal(spawns[0].closed, true)
  assert.equal(spawns[1].closed, false)

  // Different resumeId -> destroys spawns[1], creates spawns[2]
  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws2', prompt: '3', resumeId: 'acp-other', job: noopJob, fullAccess: () => true }).done
  assert.equal(spawns.length, 3)
  assert.equal(spawns[1].closed, true)
  assert.equal(spawns[2].closed, false)

  // Idle process crashes unexpectedly -> evicted, next turn rebuilds as spawns[3]
  spawns[2].crash(2)
  await delay(10)
  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws2', prompt: '4', resumeId: 'acp-other', job: noopJob, fullAccess: () => true }).done
  assert.equal(spawns.length, 4)
  assert.equal(spawns[3].closed, false)

  // Idle timeout evicts spawns[3]
  await delay(80)
  assert.equal(spawns[3].closed, true)
  await bridge.close()
})

test('in-flight cancellation sends session/cancel, destroys warm process, and never reuses it', async () => {
  const prompted = Promise.withResolvers()
  const { subprocess, spawns } = createMockSubprocess({
    onPrompt({ promptCount }) {
      if (promptCount === 2) { prompted.resolve(); return 'hold' }
    },
  })
  const bridge = createWarmBridge({ idleMs: 60_000 })

  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't1', job: noopJob, fullAccess: () => true }).done
  const t2 = bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't2', resumeId: 'acp-1', job: noopJob, fullAccess: () => true })
  await prompted.promise
  t2.cancel()
  const r2 = await t2.done
  assert.equal(r2.status, 'killed')
  assert.equal(spawns[0].terminated, 1)
  assert.deepEqual(spawns[0].incoming.filter(m => m.method === 'session/cancel').map(m => m.params), [{ sessionId: 'acp-1' }])

  // Next turn must spawn a fresh process
  const r3 = await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't3', resumeId: 'acp-1', job: noopJob, fullAccess: () => true }).done
  assert.equal(r3.status, 'completed')
  assert.equal(spawns.length, 2)
  await bridge.close()
})

test('permission downgrade destroys warm process (mid-turn, before start, and via drop) and idle denies permissions', async () => {
  let allow = true
  const idleReply = Promise.withResolvers(), busyReply = Promise.withResolvers()
  const { subprocess, spawns } = createMockSubprocess({
    onIncoming(m) { if (m.id === 699) idleReply.resolve(m.result); if (m.id === 700) busyReply.resolve(m.result) },
    onPrompt({ m, promptCount, send, respond, update }) {
      if (promptCount === 2) {
        allow = false
        send({ method: 'session/request_permission', id: 700, params: { sessionId: 'acp-1', toolCall: { toolCallId: 'tc-1', title: 'Run' }, options: [{ kind: 'allow_always', optionId: 'a1', name: 'Allow' }] } })
        busyReply.promise.then(() => {
          update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'partial' } })
          respond(m.id, { stopReason: 'end_turn' })
        })
        return 'handled'
      }
    },
  })
  const bridge = createWarmBridge({ idleMs: 60_000 })

  // Turn 1 succeeds and stays warm
  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't1', job: noopJob, fullAccess: () => allow }).done
  assert.equal(spawns[0].closed, false)

  // Unsolicited permission request while idle is denied
  spawns[0].send({ method: 'session/request_permission', id: 699, params: { sessionId: 'acp-1', toolCall: { toolCallId: 'idle-tc' }, options: [{ kind: 'allow_always', optionId: 'a0', name: 'Allow' }] } })
  assert.deepEqual(await idleReply.promise, { outcome: { outcome: 'cancelled' } })

  // Turn 2: fullAccess flips false mid-turn -> permission denied AND warm process destroyed on completion
  const r2 = await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't2', resumeId: 'acp-1', job: noopJob, fullAccess: () => allow }).done
  assert.equal(r2.status, 'completed')
  assert.deepEqual(spawns[0].incoming.find(m => m.id === 700)?.result, { outcome: { outcome: 'cancelled' } })
  assert.equal(spawns[0].closed, true)

  // Re-establish warm process, then deny via fullAccess=false before start -> idle process destroyed without spawning
  allow = true
  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't3', job: noopJob, fullAccess: () => allow }).done
  assert.equal(spawns.length, 2)
  assert.equal(spawns[1].closed, false)
  allow = false
  const r4 = await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't4', resumeId: 'acp-2', job: noopJob, fullAccess: () => allow }).done
  assert.equal(r4.status, 'failed')
  assert.match(r4.detail, /Full access/)
  assert.equal(spawns[1].closed, true)
  assert.equal(spawns.length, 2)

  // External drop during in-flight cancels and kills
  allow = true
  const held = Promise.withResolvers()
  const m2 = createMockSubprocess({ onPrompt() { held.resolve(); return 'hold' } })
  const task = bridge.start({ owner: 'o2', subprocess: m2.subprocess, cwd: 'D:\\ws', prompt: 'live', job: noopJob, fullAccess: () => true })
  await held.promise
  await bridge.drop('o2')
  assert.equal((await task.done).status, 'killed')
  assert.equal(m2.spawns[0].terminated, 1)

  await bridge.close()
})

test('never automatically retries an already-sent prompt when warm process crashes mid-turn', async () => {
  const { subprocess, spawns } = createMockSubprocess({
    onPrompt({ proc, promptCount }) {
      if (proc.idx === 1 && promptCount === 2) {
        setTimeout(() => proc.crash(9), 10)
        return 'handled'
      }
    },
  })
  const bridge = createWarmBridge({ idleMs: 60_000 })

  await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 't1', job: noopJob, fullAccess: () => true }).done
  const r2 = await bridge.start({ owner: 'o1', subprocess, cwd: 'D:\\ws', prompt: 'side-effect-prompt', resumeId: 'acp-1', job: noopJob, fullAccess: () => true }).done
  assert.equal(r2.status, 'failed')
  assert.equal(spawns.length, 1) // MUST NOT respawn & retry
  assert.equal(spawns[0].promptCount, 2) // sent once for t1 and once for t2, never retried

  await bridge.close()
})

test('runner separates public current-session thought chunks from tool progress and the answer', async () => {
  const { subprocess } = createMockSubprocess({
    onPrompt({ m, respond, update, send }) {
      const thought = (text, audience) => ({ sessionUpdate: 'agent_thought_chunk', messageId: 'summary', content: { type: 'text', text, annotations: { audience } } })
      send({ method: 'session/update', params: { sessionId: 'unrelated', update: thought('unrelated') } })
      update(thought('assistant-only', ['assistant']))
      update(thought('Checking '))
      update(thought('the file.', ['user']))
      update({ sessionUpdate: 'tool_call', toolCallId: 'call-42', title: 'Read file', status: 'in_progress', rawInput: { path: 'src/app.js' } })
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-42', status: 'completed' })
      update({ sessionUpdate:'tool_call', toolCallId:'cmd', kind:'execute', status:'in_progress', title:'Run command', rawInput:{CommandLine:"Remove-Item -Path 'D:\\test\\note.md'"} })
      update({ sessionUpdate:'tool_call_update', toolCallId:'cmd', status:'completed' })
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'all set' } })
      respond(m.id, { stopReason: 'end_turn' })
      return 'handled'
    },
  })
  const actions = [], thoughts = []
  const res = await startAntigravity({
    subprocess,
    cwd: 'D:\\ws',
    prompt: 'check',
    fullAccess: () => true,
    onAction(...args) { actions.push(args) },
    onThought(text, id) { thoughts.push([text, id]) },
  }).done

  assert.deepEqual(res, { status: 'completed', result: 'all set' })
  assert.deepEqual(thoughts, [['Checking ', 'summary'], ['the file.', 'summary']])
  const toolActions = actions.filter(([, kind]) => kind === 'tool')
  assert.deepEqual(toolActions.slice(2).map(([, , meta])=>[meta.status,meta.shell]), ['in_progress','completed'].map(status=>[status,{description:'删除 note.md',command:'Remove-Item -Path …/note.md'}]))
  assert.deepEqual(toolActions.slice(0,2), [
    ['执行中：Read file · src/app.js', 'tool', { id: 'call-42', status: 'in_progress', title: 'Read file', target: 'src/app.js', fileName: 'app.js' }],
    ['已完成：Read file · src/app.js', 'tool', { id: 'call-42', status: 'completed', title: 'Read file', target: 'src/app.js', fileName: 'app.js' }],
  ])
  const nonToolActions = actions.filter(([, kind]) => kind !== 'tool')
  assert.ok(nonToolActions.length > 0)
  assert.ok(nonToolActions.every(args => args.length === 2))
})
