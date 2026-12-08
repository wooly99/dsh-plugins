import { createHash } from 'node:crypto'
import { z } from 'zod'

export const ACTIVITY_ROUTE = '/api/antigravity-acp/activity'
const tool = z.object({id:z.string(), kind:z.string().optional(), title:z.string(), target:z.string().optional(), fileName:z.string().optional(), status:z.string(), updatedAt:z.number()})
const record = z.object({owner:z.string(), turn:z.number().int(), step:z.number().int(), status:z.string(), startedAt:z.number(), finishedAt:z.number().optional(), tools:z.array(tool), dropped:z.number().int()})
export const activityTables = { direct_activities: { valueSchema:record } }
const prefixOf = owner => createHash('sha256').update(owner).digest('hex') + '_'
const keyOf = (owner, turn, step) => `${prefixOf(owner)}${turn}_${step}`
const coord = n => Number.isSafeInteger(n) && n >= 0
const line = (s, n) => typeof s === 'string' ? s.replace(/\s+/g,' ').trim().slice(0,n) : ''
const statusOf = { pending:'pending', in_progress:'running', completed:'completed', failed:'failed' }
const json = (data, status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}})

export function installActivity(ctx, domain) {
  const table = domain.table('direct_activities'), live = new Map(), watchers = new Map(), encoder = new TextEncoder()
  let closed = false, closing
  function send(key, row, end=false) {
    for (const stream of [...(watchers.get(key) ?? [])]) { stream.send(row); if (end) stream.close() }
  }
  function read(owner, turn, step) {
    const key=keyOf(owner,turn,step), current=live.get(key)?.row, row=current ?? table.get(key)
    if (!row?.tools.length || row.owner!==owner || row.turn!==turn || row.step!==step) return null
    return structuredClone(!current && row.status==='running' ? {...row,status:'interrupted'} : row)
  }
  function* coordinates(owner) {
    const prefix = prefixOf(owner)
    // Keys carry an owner hash. Do not open another conversation's tool records to select a turn.
    for (const keys of [table.keys(), live.keys()]) for (const key of keys) {
      if (key.startsWith(prefix)) yield key.slice(prefix.length).split('_').map(Number)
    }
  }
  function readSession(owner) {
    const out={}
    for (const [turn,step] of coordinates(owner)) {
      const k = `${turn}:${step}`
      if (!Object.hasOwn(out,k)) { const row = read(owner,turn,step); if (row) out[k] = row }
    }
    return out
  }
  function begin({ owner, turn, step }) {
    if (closed || !owner || !coord(turn) || !coord(step)) return null
    const key=keyOf(owner, turn, step), row={owner,turn,step,status:'running',startedAt:Date.now(),tools:[],dropped:0}
    let timer, saving=Promise.resolve(), ended
    function save() {
      clearTimeout(timer); timer=undefined
      if (row.tools.length) { const copy=structuredClone(row); saving=saving.then(()=>table.put(key,copy)).catch(e=>ctx.logger.warn(`Antigravity activity: ${e.message}`)) }
      return saving
    }
    function action(_label, kind, meta) {
      if (ended || closed || kind!=='tool' || !meta?.id) return
      // Observe only the display fields. Never copy a file body, result or thought into the tool record.
      let item=row.tools.find(t=>t.id===meta.id)
      if (!item) { item={id:meta.id, title:'', status:'unknown'};row.tools.push(item) }
      const verb=line(meta.kind,32) || item.kind, title=line(meta.title,120) || item.title
      const target=line(meta.target,260) || item.target || '', status=statusOf[meta.status] ?? item.status
      const fileName = meta.fileName ?? item.fileName
      if (item.kind===verb && item.title===title && (item.target??'')===target && item.fileName===fileName && item.status===status && item.updatedAt) return
      Object.assign(item,{...(verb && {kind:verb}),...(fileName && {fileName}),title,target,status,updatedAt:Date.now()})
      if (row.tools.length>200) { row.tools.shift();row.dropped++ }
      timer??=setTimeout(save,1000)
      send(key,row)
    }
    function finish(status) {
      if (ended) return ended
      // An end_turn is not a tool result. Keep each tool's last actual report.
      row.status=status;row.finishedAt=Date.now()
      send(key,row.tools.length?row:null,true)
      ended=save().finally(()=>{ if(live.get(key)?.row===row)live.delete(key) })
      return ended
    }
    live.set(key,{row,finish});return {action,finish}
  }
  function subscribe(key, owner, turn, step, signal) {
    let close
    const stream = new ReadableStream({start(controller) {
      const set=watchers.get(key) ?? new Set();watchers.set(key,set)
      const sub={send(data){ controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`)) },close(){close(true)}}
      let done=false
      close=(end=true)=>{if(done)return;done=true;set.delete(sub);if(!set.size)watchers.delete(key);signal.removeEventListener('abort',onAbort);if(end)controller.close()}
      const onAbort=()=>close()
      if(signal.aborted||closed){close();return}
      set.add(sub);signal.addEventListener('abort',onAbort,{once:true})
      const row=read(owner,turn,step);sub.send(row);if(row && row.status!=='running')close()
    },cancel(){close(false)}})
    return new Response(stream,{headers:{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store'}})
  }
  ctx.connection?.fetch.register({path:ACTIVITY_ROUTE,methods:['GET'],requestBody:'buffered', fetch(req){
    const q=new URL(req.url).searchParams, owner=q.get('sessionId');if(!owner||owner.length>256)return json(null,400)
    if(!q.has('turn')&&!q.has('step'))return json(readSession(owner))
    if(!/^\d+$/.test(q.get('turn'))||!/^\d+$/.test(q.get('step')))return json(null,400)
    const turn=Number(q.get('turn')),step=Number(q.get('step'));if(!coord(turn)||!coord(step))return json(null,400)
    return q.get('stream')==='1'?subscribe(keyOf(owner,turn,step),owner,turn,step,req.signal):json(read(owner,turn,step))
  }})
  ctx.on('session/event',(s,e)=>{ // also close a listener opened before a rejected/empty step
    if(e.type!=='step/end'||!watchers.size)return
    const {turn,step}=e.data,key=keyOf(s.id,turn,step);if(!live.has(key))send(key,read(s.id,turn,step),true)
  })
  async function removeSession(owner) {
    await Promise.all([...live.values()].filter(x=>x.row.owner===owner).map(x=>x.finish('interrupted')))
    await table.deleteMany([...table.entries()].filter(([,r])=>r.owner===owner).map(([k])=>k))
  }
  ctx.on('api-session/removed',removeSession)
  function dispose(){
    if(closing)return closing
    closed=true;closing=Promise.allSettled([...live.values()].map(x=>x.finish('interrupted')))
    for(const key of watchers.keys())send(key,null,true)
    return closing
  }
  ctx.effect(()=>dispose)
  return {begin,read,readSession,removeSession,dispose}
}
