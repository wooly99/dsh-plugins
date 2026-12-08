import test from 'node:test'
import assert from 'node:assert/strict'
import {installActivity} from '../direct-activity.js'
import {nativeTurn, registerReceipts} from '../native-steps.js'
import {commandDisplay, displayFileName} from '../command-display.js'

// Exercise the actual Desktop HTTP handler and Web Streams.
test('live activity is owner-bound, merges a tool by id and never invents its outcome', async()=>{
  const rows=new Map();let route
  const ctx={effect(){},on(){},logger:console,connection:{fetch:{register(r){route=r}}}}
  const activity=installActivity(ctx,{table:()=>({put(k,v){rows.set(k,v)},get:k=>rows.get(k),keys:()=>rows.keys(),entries:()=>rows.entries(),deleteMany(keys){for(const k of keys)rows.delete(k)}})})
  assert.equal(route.requestBody,'buffered', 'the Desktop HTTP bridge must not attach a body stream to GET')
  const where={owner:'one',turn:1,step:1};const run=activity.begin(where)
  const stream=route.fetch(new Request('https://host/api/antigravity-acp/activity?sessionId=one&turn=1&step=1&stream=1')).text()
  run.action('private placeholder','thought');run.action('file body','tool',{id:'1',kind:'read',target:'notes.md',status:'pending',title:'File notes.md',rawOutput:'secret'});run.action('ignored','tool',{id:'1',status:'in_progress'})
  await run.finish('completed');const frames=(await stream).split('\n').filter(s=>s.startsWith('data:')).map(s=>JSON.parse(s.slice(5)));assert.ok(frames.some(x=>x?.tools[0]?.status==='pending'))
  const [key,row]=[...rows][0];assert.match(key,/^[\w-]+$/);assert.equal(row.status,'completed');assert.equal(row.tools.length,1);assert.equal(row.tools[0].status,'running');assert.equal(row.tools[0].kind,'read');assert.equal(row.tools[0].target,'notes.md');assert.doesNotMatch(JSON.stringify(row),/secret|private placeholder|file body/)
  const silent=activity.begin({...where,turn:2});await silent.finish('killed');assert.equal(rows.size,1);assert.deepEqual(activity.readSession('two'),{});await activity.removeSession('one');assert.equal(rows.size,0);await activity.dispose()
})

test('command captions describe proven operations without copying shell text or secrets',()=>{
  assert.deepEqual(commandDisplay("Remove-Item -Path 'D:\\private\\报告 示例.md'"), {description:'删除 报告 示例.md',command:"Remove-Item -Path '…/报告 示例.md'"})
  assert.equal(commandDisplay('Get-ChildItem -Force | Select-Object Mode, Name, Length').description,'列出当前目录')
  assert.deepEqual(commandDisplay('git status --porcelain'),{description:'执行 git status', command:'git status …'})
  assert.deepEqual(commandDisplay('git status && git add notes.md'),{description:'执行 git', command:'git …'})
  for(const args of ['-WhatIf notes.md','-Path *.md','a.md; echo secret','a.md\necho secret','Env:\\TOKEN','@params','#notes.md']) assert.deepEqual(commandDisplay(`Remove-Item ${args}`),{description:'执行 Remove-Item',command:'Remove-Item …'})
  assert.equal(commandDisplay('Running command'),undefined)
  assert.equal(commandDisplay('private-token argument'),undefined)
  assert.equal(commandDisplay('curl -H "Authorization: secret" https://private.test/secret').command,'curl …')
})

test('native receipts are one-shot and owner-bound; failures, cancellation and missing outcomes never turn green',async()=>{
  let definition,when
  const agent={id:'one',session:{}}, runs=new Map(), signal=new AbortController().signal
  registerReceipts({register(d,o){definition=d;when=o.when}},runs,'antigravity',()=>true)
  assert.equal(when({agent,modelSelection:{provider:'other'}}),false)
  assert.equal(displayFileName('https://private.test/secret'),undefined)
  for (const state of ['completed','failed','unreported','cancelled','permission-revoked']) {
    const queue=[], run=nativeTurn({agent},signal,{},(async function*(){yield* queue})());runs.set(agent.id,run)
    const call=run.observe({id:'a',kind:'read',fileName:displayFileName('D:\\private\\报告 示例.md'),target:'do not send',status:'in_progress'})
    queue.push({type:'acp-call',index:0,call})
    const chunks=await Array.fromAsync(run.part()), block=chunks.find(c=>c.type==='block-end').block
    assert.deepEqual(JSON.parse(block.arguments),{description:'读取 报告 示例.md'})
    const args=JSON.parse(block.arguments), controller=new AbortController(), exec={agent,callId:block.id,signal:controller.signal}
    await assert.rejects(definition.execute(args,{...exec,agent:{id:'other'}}),/No matching/)
    const body=definition.execute(args,exec)
    await assert.rejects(definition.execute(args,exec),/No matching/)
    if (state === 'unreported') run.finishReceipts()
    else if (state === 'cancelled') controller.abort()
    else if (state === 'permission-revoked') run.close(state)
    else assert.equal(run.observe({id:'a',status:state}),undefined)
    if(state==='completed'){
      const value=await body;assert.equal(definition.output.presentationMeta(args,value)['dsh-go/view'].title,args.description)
    } else await assert.rejects(body, {failed:/报告失败/,cancelled:/abort/i,unreported:/未报告结果/,'permission-revoked':/完全权限已撤销/}[state])
    run.close()
  }
})
