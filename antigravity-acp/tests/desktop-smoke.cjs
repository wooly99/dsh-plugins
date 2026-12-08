// Opt-in: uses the signed-in CLI and its model service. Run with DSH's Electron
// runtime (ELECTRON_RUN_AS_NODE=1) and DSH_INSTALL_DIR from a Full access session.
const assert = require('node:assert/strict')
const { mkdtemp, readFile, writeFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join, resolve, dirname } = require('node:path')
const { randomUUID } = require('node:crypto')
const { createRequire } = require('node:module')
const { startAntigravity } = require('../runner.js')

async function main() {
  const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const ctx = new (host('@deepseek-ai/cordis').Context)()
  const mount = ctx.plugin(host('@deepseek-ai/dsh-subprocess-local').default)
  await mount.await()
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-antigravity-smoke-'))
  try {
    const token = 'ACP-' + randomUUID().slice(0, 8)
    const guide = await readFile(join(__dirname, '../README.md'), 'utf8')
    await writeFile(join(cwd, 'guide.txt'), `Check: ${token}\n${guide}`)
    for (const stop of process.argv.includes('--stop-only') ? [true] : [false, true]) {
      const types = new Set()
      const task = startAntigravity({ subprocess: ctx.get('subprocess'), cwd, fullAccess: () => true,
        prompt: '只读任务。用文件工具读取当前目录的 guide.txt。在回复中原样给出首行 Check 的值，并从使用者角度用一句中文评审这个插件的发现入口、派工、反馈和界面一致性。仅基于说明，不要假设看到了界面。不要修改任何文件。',
        job: {
          append(line, { channel }) {
            assert.equal(channel, 'log')
            const frame = JSON.parse(line)
            const type = frame.params?.update?.sessionUpdate ?? frame.method
            if (!types.has(type)) console.log('  event:', type)
            types.add(type)
            if (frame.method === 'acp/error') console.error(frame.detail, frame.stderr ?? '')
            if (stop && frame.method === 'session/update') task.cancel()
          },
          updateProgress(phase) { console.log(phase) },
        },
      })
      const timer = setTimeout(task.cancel, 120000)
      let outcome
      try { outcome = await task.done } finally { clearTimeout(timer) }
      console.log(stop ? 'Stop:' : 'Review:', outcome)
      assert.equal(outcome.status, stop ? 'killed' : 'completed')
      assert.ok(types.size > 0, 'received ACP updates')
      if (!stop) assert.ok(outcome.result.includes(token), 'read the actual fixture')
    }
  } finally {
    await mount.dispose()
    assert.equal(dirname(resolve(cwd)), resolve(tmpdir()))
    assert.ok(cwd.startsWith(join(tmpdir(), 'dsh-antigravity-smoke-')))
    await rm(cwd, { recursive: true, force: true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
