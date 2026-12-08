import assert from 'node:assert/strict'
import test from 'node:test'
import { bindStartup } from '../index.js'

function fixture() {
  const root = { fiber: { state: 'active' } }
  let dispose
  const ctx = { root, effect: effect => { dispose = effect() } }
  const modes = []
  const set = async mode => { modes.push(mode) }
  return { root, ctx, modes, set, dispose: () => dispose() }
}

test('enabling and disabling the plugin adds and removes autostart', async () => {
  const host = fixture()
  await bindStartup(host.ctx, host.set)
  assert.deepEqual(host.modes, ['on'])
  await host.dispose()
  assert.deepEqual(host.modes, ['on', 'off'])
})

test('quitting the app leaves autostart enabled for the next login', async () => {
  const host = fixture()
  await bindStartup(host.ctx, host.set)
  host.root.fiber.state = 'unloading'
  await host.dispose()
  assert.deepEqual(host.modes, ['on'])
})

test('failed activation surfaces the error without removing an existing entry', async () => {
  const host = fixture()
  const failure = new Error('registration failed')
  await assert.rejects(bindStartup(host.ctx, async mode => {
    await host.set(mode)
    throw failure
  }), failure)
  await host.dispose()
  assert.deepEqual(host.modes, ['on'])
})
