import { randomUUID } from 'node:crypto'
import { addAbortListener } from 'node:events'
import { displayFileName } from './command-display.js'

// This provider-private tool has no execution capability. Its inputs are display text;
// the DSH-issued execution context must match a receipt already issued by this live ACP turn.
export const RECEIPT = 'antigravity'
const verbs = new Map(Object.entries({read:'读取',edit:'写入',delete:'删除',move:'移动',execute:'执行命令',search:'搜索',fetch:'网络请求',think:'思考工具',switch_mode:'切换模式'}))
const files = new Set(['read','edit','delete','move'])
function displayArgs(meta) {
  if (meta.kind === 'execute' && meta.shell) return meta.shell
  const verb = verbs.get(meta.kind) ?? '工具调用'
  const leaf = files.has(meta.kind) && displayFileName(meta.fileName)
  return {description:leaf ? `${verb} ${leaf}` : verb}
}
const text = {type:'string'}
const fields = {description:text, command:text}
const elapsed = ms => ms < 100 ? '< 0.1 秒' : `${(ms / 1000).toFixed(1)} 秒`

export function registerReceipts(tools, turns, provider, hasAccess) {
  return tools.register({
    name: RECEIPT,
    description: 'Receive the outcome of an operation already reported by this Antigravity turn. Cannot perform operations.',
    parameters: {type:'object', required:['description'], additionalProperties:false, properties:fields},
    output: {
      schema: {type:'object', required:['description'], additionalProperties:false, properties:{...fields, durationMs:{type:'integer'}}},
      render: (_, v) => [{type:'text', text:`${v.description} · 已完成${v.durationMs == null ? '' : `（工具用时 ${elapsed(v.durationMs)}）`}`}],
      presentationMeta: (_, v) => ({'dsh-go/view': {type:'stack', title:v.description,
        children:[{type:'list', items:[{title:v.command || '操作结果', trailing:'已完成', tone:'good',
          ...(v.durationMs != null && {subtitle:`工具用时 ${elapsed(v.durationMs)}`})}]}],
      }}),
    },
    async execute(args, exec) {
      const turn = turns.get(exec.agent?.id), receipt = turn?.awaiting
      if (!receipt || turn.agent !== exec.agent || exec.parent || exec.callId !== receipt.id || args?.description !== receipt.args.description || args?.command !== receipt.args.command || receipt.claimed) {
        throw new Error('No matching Antigravity operation.')
      }
      if (!hasAccess(exec.agent.session)) throw new Error('完全权限已撤销，Antigravity 已停止')
      receipt.claimed = true
      exec.signal.throwIfAborted()
      const stop = addAbortListener(exec.signal, () => receipt.done.resolve('interrupted'))
      try {
        const outcome = await receipt.done.promise
        exec.signal.throwIfAborted()
        if (outcome === 'permission-revoked') throw new Error('完全权限已撤销，Antigravity 已停止')
        if (outcome === 'interrupted') throw new Error('Antigravity 已停止，未收到工具结果')
        if (outcome !== 'completed') throw new Error(outcome === 'failed' ? 'Antigravity 报告失败' : 'Antigravity 未报告结果')
        return {...receipt.latest, ...(receipt.durationMs != null && {durationMs:receipt.durationMs})}
      } finally { stop[Symbol.dispose]() }
    },
  },{when:({agent,modelSelection})=>modelSelection.provider === provider && hasAccess(agent.session)})
}

// A single live agy prompt can span several native DSH steps. Pausing the consumer
// at a call boundary does not stop ACP; later deltas and tool results stay in order.
export function nativeTurn(context, signal, selection, iterator) {
  const calls = new Map()
  const run = {...context, signal, selection, awaiting:null, closed:false,
    observe(meta) {
      if (!meta?.id || run.closed) return
      let call = calls.get(meta.id)
      const fresh = !call
      const terminal = meta.status === 'completed' || meta.status === 'failed'
      if (fresh) {
        const args = displayArgs(meta)
        call = {id:`agy-${randomUUID()}`, args, latest:args, start:terminal ? undefined : performance.now(), done:Promise.withResolvers()}
        calls.set(meta.id, call)
      } else if (meta.kind && !call.ended) call.latest = displayArgs(meta)
      if (terminal && !call.ended) {
        call.ended = true
        if (call.start != null) call.durationMs = Math.round(performance.now() - call.start)
        call.done.resolve(meta.status)
      }
      return fresh ? call : undefined
    },
    finishReceipts(reason = 'unreported') {
      for (const call of calls.values()) call.done.resolve(reason)
    },
    async *part() {
      run.awaiting=null
      for (;;) {
        const {value,done}=await iterator.next()
        if (done) return
        if (value.type !== 'acp-call') {yield value;continue}
        const {call,index}=value, block={type:'tool-call',id:call.id,name:RECEIPT,arguments:JSON.stringify(call.args)}
        run.awaiting=call
        yield {type:'block-start',index,blockType:'tool-call'}
        yield {type:'tool-call-delta',index,id:block.id,name:block.name,argumentsDelta:block.arguments}
        yield {type:'block-end',index,block}
        yield {type:'finish',reason:{kind:'tool-calls'}}
        return
      }
    },
    close(reason = 'interrupted') {
      run.closed = true
      run.finishReceipts(reason)
      calls.clear()
    },
  }
  return run
}
