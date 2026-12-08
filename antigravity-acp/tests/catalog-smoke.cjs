// Exercises the same listModels + resolveModelInfo calls as buildModelCatalog,
// through the installed Desktop LlmRuntime rather than a test registry.
const assert=require('node:assert/strict'),{join}=require('node:path'),{createRequire}=require('node:module')
const host=createRequire(join(process.env.DSH_INSTALL_DIR,'package.json'))
const {installDirect}=require('../direct.js'), {probeCatalog}=require('../protocol.js')
async function main(){
  const ctx=new(host('@deepseek-ai/cordis').Context)(), life=new AbortController()
  const mounts=[ctx.plugin(host('@deepseek-ai/dsh-llm').LlmRuntime),ctx.plugin(host('@deepseek-ai/dsh-subprocess-local').default)]
  try {
    await Promise.all(mounts.map(x=>x.await())); const cache=await probeCatalog(ctx.get('subprocess'),{},life.signal,true)
    mounts.push(ctx.plugin({inject:['llm','subprocess'],apply(c){installDirect(c,{getCatalog:async()=>cache,start:()=>assert.fail('listing dispatched a prompt'),fullAccess:()=>false,lifetimeSignal:life.signal})}}));await mounts.at(-1).await()
    const group=ctx.llm.listProviders().find(x=>/antigravity/i.test(x.name));assert.ok(group)
    const models=await ctx.llm.listModels(group.id); assert.equal(models.length,cache.model.options.length)
    for(const model of models){const meta=await ctx.llm.resolveModelInfo(group.id,model.id);assert.deepEqual(meta.reasoning?.efforts.map(e=>e.id)??[], cache.levelsByModel[model.id].options.map(e=>e.value)); assert.ok(meta.context?.contextWindow>0); assert.equal(meta.context.contextWindow,cache.windows[model.id]); console.log(group.name,'/',meta.name,meta.context.contextWindow,meta.reasoning?.efforts.map(e=>e.name).join(', ')??'(CLI default)')}
  }finally{life.abort();for(const m of mounts.reverse())await m.dispose()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
