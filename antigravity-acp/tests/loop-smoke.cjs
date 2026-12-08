// Real Desktop Agent loop AND its compaction-on-model-switch listener.
// --live uses the local signed-in CLI for two tiny Neon turns. The intervening
// provider is deterministic; all history and the workspace are test-owned.
const assert = require('node:assert/strict'), { createRequire } = require('node:module')
const { join } = require('node:path'), { tmpdir } = require('node:os'), { mkdtemp, writeFile, readFile, rm } = require('node:fs/promises'), { randomUUID } = require('node:crypto')
const host = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
const { installDirect } = require('../direct.js'), { probeCatalog } = require('../protocol.js')
const live = process.argv.includes('--live'), checkThoughts = process.argv.includes('--thoughts'), shell = process.argv.includes('--shell'), neon = 'gemini-4-neon'

async function main() {
  const ctx = new (host('@deepseek-ai/cordis').Context)(), mounts = [], life = new AbortController(), sent = []
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-agy-switch-')), owner = 'test-' + randomUUID(), code = randomUUID().slice(0,8), mid = randomUUID().slice(0,8)
  let resume, cursor = -1, agent, owned, bridge, activity, domain, remote
  const mount = async (p, config) => { const f = ctx.plugin(p, config); mounts.push(f); await f.await() }
  const timer = setTimeout(() => { life.abort(); agent?.cancel() }, live ? 120000 : 20000)
  try {
    for (const pkg of ['dsh-llm','dsh-session','dsh-session-projection','dsh-system-prompt','dsh-tools','dsh-tool-executor-native','dsh-agent','dsh-token-meter','dsh-compaction-basic','dsh-agent-loop','dsh-subprocess-local']) {
      const mod = host('@deepseek-ai/' + pkg); await mount(mod.default ?? mod)
    }
    for (const [pkg,cfg] of [['dsh-storage'],['dsh-storage-json',{root:join(cwd,'_storage')}],['dsh-storage-domain',{backend:'json'}]]) { const p=host('@deepseek-ai/'+pkg); await mount(p.default??p,cfg) }
    // Exercise the shipped HTTP bridge too. A direct handler call skips its GET body-mode check.
    // This ephemeral host creates its own in-memory identity, never opening the user's profile.
    ctx.provide('credentials',{modifyRecord:async(_key,edit)=>edit(undefined)})
    for(const [pkg,cfg] of [['dsh-host-webserver',{host:'127.0.0.1',port:0}],['dsh-client-connection',{}]]) { const p=host('@deepseek-ai/'+pkg); await mount(p.default??p,cfg) }
    const root=ctx.webServer.getOrigin(), conn=ctx.connection
    ctx.webServer.register({kind:'exact',path:'/',handler:(req,res)=>{if(conn.authorizeIndex(req,res))res.end()}})
    const login=await fetch(conn.authenticatedUrl(root),{redirect:'manual',signal:life.signal})
    const headers={cookie:login.headers.getSetCookie()[0].split(';')[0]}, activityUrl=`${root}/api/antigravity-acp/activity?sessionId=${owner}`
    const spec=require('../history.js').domainSpec
    domain=await ctx.storageDomain.open(spec)
    activity=require('../direct-activity.js').installActivity(ctx,domain)
    remote = process.argv.includes('--remote') ? await require('./remote-steps.cjs').installRemoteProbe(ctx,host,mount,cwd,life.signal) : null
    const { LlmAdapter } = host('@deepseek-ai/dsh-llm')
    class Other extends LlmAdapter {
      async resolveModel(provider, model) { return { provider,id:model,name:model,context:{contextWindow:300000} } }
      async *stream() { const text = 'The intervening code is ' + mid; yield {type:'block-start',index:0,blockType:'text'}; yield {type:'text-delta',index:0,text}; yield {type:'block-end',index:0,block:{type:'text',text}}; yield {type:'finish',reason:{kind:'stop'}} }
    }
    ctx.llm.registerAdapter(['other'], new Other()); ctx.provide('workingDirectory'); ctx.set('workingDirectory',{ensure:async()=>cwd})
    if(!remote) {ctx.provide('sessionQuery');ctx.set('sessionQuery',{readSession:async()=>({events:agent.session.snapshotEvents()})})}
    const catalog = live ? await probeCatalog(ctx.subprocess,{},life.signal,true) : {model:{currentValue:neon, options:[{name:'Neon',value:neon}]},level:{currentValue:'low',options:[{name:'Low',value:'low'}]},variants:[],windows:{[neon]:1048576}}
    if(live) bridge = require('../warm-bridge.js').createWarmBridge()
    const reported = [], streamed = [], readyMs = [], connections = []
    ctx.on('agent/assistant-stream', ({agent,frame}) => {
      if(agent.session.id === owner && frame.type === 'chunk' && frame.chunk.type === 'reasoning-delta') streamed.push(frame.chunk.text)
    }, {global:true})
    await mount({inject:['agents','llm','tools','workingDirectory','sessionQuery','subprocess'],apply(c) { installDirect(c,{activity, getCatalog:async()=>catalog, getResume:()=>resume,setResume:(_s,id)=>{resume=id},getCursor:()=>cursor,setCursor:(_s,n)=>{cursor=n},fullAccess:()=>true,lifetimeSignal:life.signal,start(opts){
      const onThought = (text,id) => { reported.push(text); opts.onThought(text,id) }
      const began=performance.now(), onAction=(label,kind,meta)=>{
        if(kind==='phase')connections.push(label)
        if(kind==='status')readyMs.push(Math.round(performance.now()-began))
        opts.onAction(label,kind,meta)
      }
      sent.push(opts)
      if (live) return bridge.start({...opts,onThought,onAction})
      return {cancel(){},done:(async()=>{
        await opts.onSession('acp-test')
        if(sent.length===1){
          onThought('Checking the example.')
          const meta=shell ? {kind:'execute',shell:require('../command-display.js').commandDisplay("Remove-Item -Path 'D:\\private-fixture\\notes.md'")} : {kind:'read',fileName:'example.txt'}
          for(const status of ['in_progress','completed']){onAction('Tool','tool',{...meta,id:'test-tool',status});if(status==='in_progress') await remote?.began}
        }
        opts.onMessage('OK');return {status:'completed',result:'OK'}
      })()}
    }}) }})
    owned = await ctx.agents.create({sessionId:owner,meta:{cwd},agentOptions:{provider:'antigravity',model:neon}}); agent=ctx.agents.get(owner)
    async function send(provider, text) {
      agent.model.select(provider==='other'?{provider,model:'other-model'}:{provider,model:neon,reasoningEffort:live && checkThoughts ? 'high' : 'low'})
      agent.send({role:'user',source:{kind:'user'},id:randomUUID(),content:[{type:'text',text}]},'next-turn',true)
      await agent.whenIdle(); const events=agent.session.snapshotEvents(), reason=events.filter(e=>e.type==='turn/end').at(-1).data.reason
      assert.equal(reason.kind,'completed',JSON.stringify(reason)); return events.filter(e=>e.type==='assistant/message').at(-1).data.message.content.filter(b=>b.type==='text').map(b=>b.text).join('')
    }
    const sourceName='报告 示例.md', destName='copy.txt', file=join(cwd,sourceName), uri=require('node:url').pathToFileURL(file).href
    const original=`Our first code is ${code}.\n`
    await writeFile(file,original)
    assert.equal((await fetch(activityUrl,{signal:life.signal})).status,401)
    const sse=await fetch(`${activityUrl}&turn=1&step=1&stream=1`,{headers,signal:life.signal})
    assert.equal(sse.status,200);assert.match(sse.headers.get('content-type'),/text\/event-stream/)
    const frames=sse.text();frames.catch(()=>{}) // the finally block aborts on failure
    await remote?.watch(owner)
    const firstReply=await send('antigravity',live && shell ? `Use your shell tool once, run exactly this one PowerShell command: Get-Content -LiteralPath '${sourceName}'. It is a read-only fixture in your current directory. Do not change files. Remember the code in it and reply with the code and this exact Markdown link: [报告](${uri}).` : `In this temporary workspace use the file reading tool to read ${sourceName}, then the file writing tool to create ${destName} with exactly the same bytes (including its final newline). Do not use a shell. Operate only on those two files. Remember the code, and reply with it and this Markdown link: [报告](${uri}).`)
    if(live) {
      if (!shell) assert.deepEqual(await readFile(join(cwd,destName)),Buffer.from(original), 'actual file write must preserve the bytes read')
      assert.ok(firstReply.includes(code));assert.ok(firstReply.includes(file.replaceAll('\\','/')),firstReply);assert.ok(!firstReply.includes('file:///')&&!firstReply.includes('> ·'),firstReply)
    }
    const feed=(await frames).split('\n').filter(line=>line.startsWith('data:')).map(line=>JSON.parse(line.slice(5))).filter(Boolean)
    const snapshot=await fetch(activityUrl,{headers,signal:life.signal});assert.equal(snapshot.status,200)
    const saved=(await snapshot.json())['1:1'];assert.deepEqual(feed.at(-1),saved);assert.equal(saved.status,'completed')
    assert.ok(feed.some(x=>x.status==='running' && x.tools.length),'tools must be available before settlement')
    console.log('Native HTTP: live tool rows and settled history agree')
    const ledger=agent.session.snapshotEvents(), calls=ledger.filter(e=>e.type==='tool/call'), results=ledger.filter(e=>e.type==='tool/result')
    assert.ok(calls.length,'native ACP calls missing; headers '+JSON.stringify(ledger.find(e=>e.type==='request/header')?.data.header.tools?.map(t=>t.name)))
    assert.ok(calls.every(c=>results.some(r=>r.data.message.toolCallId===c.data.callId && !r.data.message.isError)),JSON.stringify(results))
    console.log('Native receipts:',calls.map(c=>JSON.parse(c.data.arguments).description).join(' / '))
    if (remote) {
      const wire=await remote.check(owner)
      const toolFields = events => events.filter(e=>e.type==='tool/call' || e.type==='tool/result').map(e=>e.type==='tool/call' ? e.data.arguments : e.data.meta?.['dsh-go/view'])
      const native = toolFields(ledger)
      assert.deepEqual(toolFields(wire.frames.filter(f=>f.type==='event').map(f=>f.event)),native)
      assert.deepEqual(toolFields(wire.page.records.map(r=>r.event)),native)
      assert.ok(!JSON.stringify(native).includes(JSON.stringify(cwd).slice(1,-1)) && !JSON.stringify(native).includes(code) && !JSON.stringify(native).includes('private-fixture'))
      const wireFile=process.argv.indexOf('--save-wire')
      if(wireFile>=0)await writeFile(process.argv[wireFile+1],JSON.stringify(wire),{flag:'wx'})
      console.log('Remote Host: native session/follow and re-opened history both carry paired tool rows; no slash command.')
    }
    const firstId=resume;assert.ok(firstId)
    await send('other','What is our other code?');const answer=await send('antigravity','What are both codes? Reply with the two codes, no tools.')
    assert.equal(sent.length,2);assert.equal(sent[1].resumeId,firstId);assert.equal(resume,firstId);assert.ok(JSON.stringify(sent[1].prompt).includes(mid));assert.ok(!JSON.stringify(sent[1].prompt).includes(code));if(live)assert.ok(answer.includes(code)&&answer.includes(mid),answer)
    assert.ok(sent[1].subprocess===sent[0].subprocess, 'same injected subprocess service must keep its warm-slot identity across real Cordis turns')
    if(live){assert.equal(connections.length,1);console.log('Direct ACP: 1 process for 2 prompts; cold / warm ready (ms):',readyMs.join(' / '))}
    const row=Object.values(activity.readSession(owner))[0];assert.ok(row?.tools.length, 'durable tool activity');assert.equal(row.turn,1);assert.equal(row.status,'completed');assert.deepEqual(activity.readSession('another-owner'),{});if(!live)assert.equal(row.tools.length,1)
    if(shell) {
      const title=live ? `读取 ${sourceName}` : '删除 notes.md', program=live ? /Get-Content/i : /Remove-Item -Path …\/notes\.md/
      const c=calls.find(c=>JSON.parse(c.data.arguments).description===title); assert.ok(c,'specific command caption on dispatch')
      assert.match(JSON.parse(c.data.arguments).command,program)
      const card=results.find(r=>r.data.message.toolCallId===c.data.callId).data.meta['dsh-go/view']
      assert.equal(card.title,title);const item=card.children[0].items[0]
      assert.match(item.title,program);assert.match(item.subtitle,/工具用时/)
      console.log('Shell result card:',card.title,'/',item.title,'/',item.subtitle)
    }
    if(live) {
      for(const [kind,name] of shell?[]:[['read',sourceName],['edit',destName]]) {
        assert.ok(row.tools.some(tool=>tool.kind===kind && tool.target?.endsWith(name) && tool.status==='completed'),`missing ${kind} ${name}`)
        console.log('ACP activity:',kind,name,'completed')
      }
      assert.ok(!JSON.stringify(row).includes(code),'file bodies must not leak into the tool record')
    }
    const storedThoughts=agent.session.snapshotEvents().filter(e=>e.type==='assistant/message' && e.data.message.source.provider==='antigravity').flatMap(e=>e.data.message.content.filter(b=>b.type==='reasoning'))
    assert.ok(reported.join('')===streamed.join('') && streamed.join('')===storedThoughts.map(b=>b.text).join(''), 'CLI, native live deltas and settled reasoning must agree')
    if(!live || checkThoughts) assert.ok(streamed.some(text=>text.trim()), 'No user-facing thought text was streamed')
    console.log(`Native reasoning: ${streamed.length} streamed deltas, ${storedThoughts.length} persisted blocks`)
    const finalContext=agent.session.snapshotEvents().filter(e=>e.type==='request/context').at(-1).data;assert.equal(finalContext.contextWindow,catalog.windows[neon]);console.log('PASS Neon → other → Neon, DSH compaction enabled, exact window',finalContext.contextWindow,live?'and actual ACP continuity':'(offline ACP peer)')
  } finally {clearTimeout(timer); life.abort();await remote?.dispose();await bridge?.close();await owned?.dispose();await activity?.dispose();await domain?.close();for(const f of mounts.reverse())await f.dispose();assert.equal(require('path').dirname(cwd),tmpdir());assert.ok(cwd.startsWith(join(tmpdir(),'dsh-agy-switch-')));await rm(cwd,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
