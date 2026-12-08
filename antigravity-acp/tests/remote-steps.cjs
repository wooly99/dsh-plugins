// An installed Remote Host connected to a disposable real native Agent, journal and ACL gateway.
const {createRequire} = require('node:module'), {join} = require('node:path'), {randomUUID} = require('node:crypto')
const assert = require('node:assert/strict')
exports.installRemoteProbe = async function(ctx,host,mount,dir,signal) {
  for (const [name,config] of [['dsh-session-persistence-jsonl',{root:join(dir,'sessions')}],['dsh-session-query'],['dsh-workspace'],['dsh-attachment-local',{dshHome:dir}],['dsh-fs'],['dsh-agent-default-model',{provider:'antigravity',model:'gemini-4-neon'}],['dsh-typert-registry'],['dsh-api-remote-access'],['dsh-api-gateway'],['dsh-commands'],['dsh-client-file-upload'],['dsh-api-session-controller']]) {
    const pkg=host('@deepseek-ai/'+name);await mount(pkg.default??pkg,config)
  }
  for(const pkg of ['dsh-commands','dsh-api-session-controller'])ctx.typert.register(host('@deepseek-ai/'+pkg+'/typert').TYPERT)
  const {HarnessRemoteBridge}=createRequire(join(process.env.DSH_PROFILE_DIR,'package.json'))('ds-harness-remote')
  const version=host('@deepseek-ai/dsh-commands/package.json').version, frames=[]
  const complete=Promise.withResolvers(), began=Promise.withResolvers(), ready=Promise.withResolvers()
  const fail=e=>{for(const w of [ready,began,complete])w.reject(e)}
  for(const w of [ready,began,complete])w.promise.catch(()=>{})
  const abort=()=>fail(signal.reason);signal.addEventListener('abort',abort,{once:true})
  function endpoint(principal) {
    const peer=ctx.connection.createPeer({principal})
    const invoke=(path,payload,signal)=>{const [namespace,method]=path.split('/');return ctx.typertGateway.invoke({namespace,method,args:payload.args,peer,signal})}
    const bridge=new HarnessRemoteBridge({dispatch:async(...args)=>{try{return {ok:true,value:await invoke(...args)}}catch(e){return {ok:false,error:{code:e.code,message:e.message}}}},open:(ep,p,s)=>ctx.typertGateway.wireStream.open(ep,p,(async function*(){})(),peer,s),failure:e=>({code:e.code??'ERR',message:e.message})},async(type,frame)=>{
      if(type==='harness.remote.stream.closed' && frame.reason==='failed'){ fail(new Error(JSON.stringify(frame.failure)));return }
      if(type!=='harness.remote.frame')return
      const v=frame.value;frames.push(v)
      if(v.type==='snapshot')ready.resolve()
      if(v.type==='event' && v.event.type==='tool/call')began.resolve()
      if(v.type==='event' && v.event.type==='turn/end')complete.resolve()
    },undefined,version)
    return {bridge,dispose:async()=>{await bridge.closeAll();await peer.dispose()}}
  }
  const owner=endpoint({kind:'owner'}), denied=endpoint({kind:'smoke',id:'no-grant'}),streamId=randomUUID()
  const request=id=>({request:{address:{kind:'session',sessionId:id},maxMessages:100}})
  const call=(ep,path,args)=>ep.bridge.call({endpoint:path,payload:{args}})
  return {began:began.promise,
    async watch(id) {
      const catalog=await call(owner,'commands/list',{agentId:id});assert.ok(catalog.ok && !catalog.value.some(c=>c.name==='agy-tools'))
      assert.equal((await call(denied,'session/page',request(id))).error.code,'remote-access/denied')
      await owner.bridge.openStream({streamId,endpoint:'session/follow',payload:{args:{request:{...request(id).request,assistantStream:true}}}})
      await ready.promise
    },
    async check(id) {
      await complete.promise
      owner.bridge.closeStream({streamId})
      const page=await call(owner,'session/page',request(id));assert.ok(page.ok,JSON.stringify(page))
      const events=page.value.records.map(r=>r.event),live=frames.filter(f=>f.type==='event').map(f=>f.event)
      const tools=events.filter(e=>e.type==='tool/call'||e.type==='tool/result');assert.ok(tools.length>=2)
      assert.deepEqual(live.filter(e=>e.type==='tool/call'||e.type==='tool/result').map(e=>[e.seq,e.type]),tools.map(e=>[e.seq,e.type]))
      assert.ok(!events.some(e=>e.type.startsWith('command/')))
      owner.bridge.compactHistoryEnabled=true // optional DSH Go reduced-history setting, on this test peer only
      const compact=await call(owner,'session/page',request(id));assert.ok(compact.ok)
      return {frames,page:page.value,compact:compact.value}
    }, async dispose(){signal.removeEventListener('abort',abort);await Promise.all([owner.dispose(),denied.dispose()])},
  }
}
