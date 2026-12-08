// Explicit live test: two actual paid CLI turns, no user files or existing conversations.
const assert = require('node:assert/strict')
const { join, dirname, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { mkdtemp, rm } = require('node:fs/promises')
const { randomUUID, createHash } = require('node:crypto')
const { buildAcpPrompt } = require('../direct-content.js')
const { prepareHandoff } = require('../transcript.js')
const { createRequire } = require('node:module')
const { deflateSync, crc32 } = require('node:zlib')
const { startAntigravity } = require('../runner.js')
const { probeCatalog } = require('../protocol.js')
function picture() {
  const chunk = (name, data) => { const b=Buffer.alloc(12+data.length); b.writeUInt32BE(data.length); b.write(name,4); data.copy(b,8); b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4); return b }
  const ih=Buffer.alloc(13); ih.writeUInt32BE(48); ih.writeUInt32BE(48,4); ih[8]=8;ih[9]=2
  const row=Buffer.alloc(145); for(let i=1;i<145;i+=3) row[i+1]=255
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),chunk('IDAT',deflateSync(Buffer.concat(Array(48).fill(row)))),chunk('IEND',Buffer.alloc(0))]).toString('base64')
}
async function main() {
  const host=createRequire(join(process.env.DSH_INSTALL_DIR,'package.json')), ctx=new (host('@deepseek-ai/cordis').Context)()
  const fiber=ctx.plugin(host('@deepseek-ai/dsh-subprocess-local').default);await fiber.await()
  const dir=await mkdtemp(join(tmpdir(),'dsh-agy-multimodal-')), subprocess=ctx.get('subprocess')
  try {
    const token=randomUUID().slice(0,10), catalog=await probeCatalog(subprocess,{},AbortSignal.timeout(30000)); console.log('CLI catalog',catalog.model.options.length,'models;',catalog.level.options.map(o=>o.value))
    const level=catalog.level.options.find(o=>o.value==='low')?.value ?? catalog.level.currentValue
    let id, actual
    const run=async prompt=>{
      const task=startAntigravity({ subprocess,cwd:dir,prompt,fullAccess:()=>true,resumeId:id,selection:{model:catalog.model.currentValue,level},onConfig:v=>{actual=v;console.log('confirmed:',v)},onSession:v=>{id=v},job:{append(){},updateProgress(v){console.log(v)}} })
      const timer=setTimeout(task.cancel,90000);try{const r=await task.done; console.log(r);assert.equal(r.status,'completed');return r.result}finally{clearTimeout(timer)}
    }
    const png=Buffer.from(picture(),'base64'), data=Buffer.from(token), ref=(name,b)=>({name,bytes:b.length,attachmentId:'sha256:'+createHash('sha256').update(b).digest('hex')})
    const image={...ref('sample.png',png),width:48,height:48,mediaType:'image/png'}, file=ref('code.txt',data)
    const user=(id,...content)=>({role:'user',source:{kind:'user'},id,content}), text=text=>({type:'text',text}), events=[]
    const addUser=m=>events.push({seq:events.length,type:'user/message',data:m});const answer=(provider,t)=>events.push({seq:events.length,type:'assistant/message',data:{message:{role:'assistant',source:{kind:'model',provider},content:[text(t)]}}})
    const fixture={sessionQuery:{readSession:async()=>({events})},attachments:{readImage:async()=>({ref:image,data:png}),async *readFileStream(){yield data}}}
    addUser(user('past',text('Please keep these for later.'),{type:'image',attachment:image},{type:'file',attachment:file}));answer('other','Understood.')
    const current=user('now',text('Reply in English with the color of the earlier picture and the code in the earlier attached file. Do not use tools.'));addUser(current)
    const handoff=await prepareHandoff(fixture,'synthetic',[current],undefined,-1,'antigravity');const first=await run(await buildAcpPrompt(fixture,handoff.messages));assert.match(first,/green/i);assert.ok(first.includes(token));assert.ok(actual.model&&actual.level)
    const original=id, middle=randomUUID().slice(0,8);answer('antigravity',first);addUser(user('interlude',text('What is the extra code?')));answer('other',`The extra code is ${middle}.`)
    const next=user('followup',text('Reply with both the original code from the file and the extra code from our intervening conversation. Do not call tools.'));addUser(next)
    const delta=await prepareHandoff(fixture,'synthetic',[next],id,handoff.through,'antigravity');const blocks=await buildAcpPrompt(fixture,delta.messages);assert.ok(!JSON.stringify(blocks).includes(token));const second=await run(blocks);assert.equal(id,original);assert.ok(second.includes(token)&&second.includes(middle));console.log('PASS historical image/file, model handoff, reasoning selection, incremental resume')
  }finally{await fiber.dispose(); assert.equal(dirname(resolve(dir)),resolve(tmpdir()));assert.ok(dir.startsWith(join(tmpdir(),'dsh-agy-multimodal-')));await rm(dir,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1})
