import test from 'node:test'
import assert from 'node:assert/strict'
import { createHistory } from '../history.js'
import { chronologicalBlocks, pendingTranscript } from '../transcript.js'
import { catalogOf, configure } from '../protocol.js'

test('history survives reopening, remains owner-bound and has a visible retention count', async () => {
  const rows = new Map(), table = {get:id=>rows.get(id),put:(id,item)=>rows.set(id,item)}
  const history = createHistory(table, assert.fail), job = {id:'antigravity-history'}, trace = history.begin(job, 'owner', 'Review')
  trace.onConfig({model:'Neon',level:'High'}); for(let i=0;i<302;i++)trace.onAction(`read ${i}`,'tool')
  assert.equal(history.read('other', job.id), null); assert.equal(history.read('owner',job.id).status,'running')
  await trace.finish({status:'completed'}); const after = createHistory(table,assert.fail).read('owner',job.id)
  assert.deepEqual([after.status,after.model,after.level,after.dropped,after.steps[0].text,after.steps.at(-1).text],['completed','Neon','High',2,'read 2','read 301'])
})
test('model selection refreshes the effort list and requires acknowledgment before prompting', async () => {
  const select=(id,currentValue,values)=>({id,currentValue,type:'select',options:values.map(value=>({value,name:value}))}); const s={ sessionId:'s',configOptions:[select('model','one',['one','two']),select('thought_level','high',['low','high','extra'])] }
  const calls=[], peer={async setSessionConfigOption({configId,value}){calls.push([configId,value]);return {configOptions:[select('model','two',['one','two']),select('thought_level',configId==='model'?'high':value,['low','high'])]}}}
  assert.equal(catalogOf(s).model.currentValue,'one'); const actual=await configure(peer,s,{model:'two',level:'low'},()=>{});assert.equal(actual.level.currentValue,'low');assert.deepEqual(calls,[['model','two'],['thought_level','low']]);await assert.rejects(configure(peer,s,{model:'two',level:'extra'},()=>{}),/not available/)
})
test('same-session handoff includes prior human uploads and other models, never infrastructure or private reasoning',()=>{
  const text=text=>({type:'text',text}),img={type:'image',attachment:{id:'picture'}},file={type:'file',attachment:{id:'file'}}
  const u=(seq,kind,id,...content)=>({type:'user/message',seq,data:{id,source:{kind},content}}), a=(seq,provider,...content)=>({type:'assistant/message',seq,data:{message:{source:{kind:'model',provider},content}}})
  const events=[u(0,'user','old',text('first'),img,file),u(1,'tool-jobs','private',text('notification')),a(2,'other',text('answer'),{type:'reasoning',text:'secret'}),u(3,'user','agy1',text('next')),a(4,'agy',text('native answer')),u(5,'user','switch',text('other turn')),a(6,'other',text('other answer')),u(7,'user','current',text('now'))]
  const all=pendingTranscript({events},-1,new Set(['current']),'agy');assert.deepEqual(all[0].content,[text('first'),img,file]);assert.ok(!JSON.stringify(all).match(/secret|notification|"now"/));const delta=chronologicalBlocks(pendingTranscript({events},3,new Set(['current']),'agy'));assert.ok(JSON.stringify(delta).includes('other answer'));assert.ok(!JSON.stringify(delta).includes('native answer'))
})
