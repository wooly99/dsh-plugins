// Opt-in two-turn timing on the *installed DSH subprocess service*. No user data.
const assert = require('node:assert/strict'), {join} = require('node:path'), {tmpdir} = require('node:os')
const {mkdtemp, rmdir} = require('node:fs/promises'), {randomUUID} = require('node:crypto'), {createRequire} = require('node:module')
const {createWarmBridge} = require('../warm-bridge.js')
async function main() {
  const host = createRequire(join(process.env.DSH_INSTALL_DIR,'package.json')), ctx = new (host('@deepseek-ai/cordis').Context)()
  const mount = ctx.plugin(host('@deepseek-ai/dsh-subprocess-local').default); await mount.await()
  const base=ctx.get('subprocess'), cwd=await mkdtemp(join(tmpdir(),'dsh-agy-warm-')), owner=randomUUID(), code=randomUUID().slice(0,8), bridge=createWarmBridge()
  let spawns=0, id
  const subprocess={resolveExecutable:(...a)=>base.resolveExecutable(...a),spawn(args){spawns++;return base.spawn(args)}}
  async function run(prompt) {
    const start=performance.now();let ready,firstToken
    const task=bridge.start({owner,subprocess,cwd,prompt,resumeId:id,fullAccess:()=>true,job:{append(){},updateProgress(){}},onSession:v=>{id=v},onAction:(_,kind)=>{if(kind==='status')ready=performance.now()-start},onMessage:()=>{firstToken??=performance.now()-start}})
    const timer=setTimeout(task.cancel,90000)
    try {const result=await task.done;assert.equal(result.status,'completed',result.detail);console.log({readyMs:Math.round(ready),firstTokenMs:Math.round(firstToken),totalMs:Math.round(performance.now()-start),spawns});return result.result}finally{clearTimeout(timer)}
  }
  try {await run(`Remember ${code}; reply only OK. No tools.`);assert.ok(id);const first=id;assert.ok((await run('Reply only with that code. No tools.')).includes(code));assert.equal(id, first);assert.equal(spawns,1)}finally{await bridge.close();await mount.dispose();await rmdir(cwd).catch(()=>{})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
