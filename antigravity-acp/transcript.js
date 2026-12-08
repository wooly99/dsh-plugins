// A source-kind filter is essential: DSH also records runtime context and job
// notifications as user-role messages. They are not what the human typed.
export function pendingTranscript(session, through, currentIds, provider) {
  const rows = []
  for (const e of session.events) {
    if (e.seq <= through) continue
    const user = e.type === 'user/message', assistant = e.type === 'assistant/message'
    if (!user && !assistant) continue
    const m = user ? e.data : e.data.message
    if (currentIds.has(m?.id)) break
    if (user ? m?.source?.kind !== 'user' : m?.source?.kind !== 'model') continue
    // An ACP continuation already contains this provider's completed reply.
    if (assistant && through >= 0 && m.source.provider === provider) continue
    const content = m.content.filter(b => b.type === 'text' || (user && (b.type === 'file' || b.type === 'image')))
    if (content.length) rows.push({ role: user ? 'user' : 'assistant', content })
  }
  return rows
}

// Bind history to the admitted input IDs rather than the mutable tail of a
// live log. Pending messages and later tool notifications cannot leak in.
export async function prepareHandoff(ctx, owner, current, resumeId, through, provider) {
  const snapshot = await ctx.sessionQuery.readSession(owner)
  const ids = new Set(current.map(m => m.id))
  const entries = snapshot.events.filter(e => e.type === 'user/message' && e.data?.source?.kind === 'user' && ids.has(e.data.id))
  if (entries.length !== ids.size || !ids.size) throw new Error('Cannot locate this user turn in its DSH conversation.')
  const end = entries.at(-1).seq
  if (resumeId && through >= end) throw new Error('This message was already sent to Antigravity.')
  const blocks = chronologicalBlocks(pendingTranscript(snapshot, resumeId ? through : -1, ids, provider))
  const messages = blocks.length ? [{ ...current[0], content: [...blocks, ...current[0].content] }, ...current.slice(1)] : current
  return { messages, through: end }
}

export function chronologicalBlocks(rows) {
  if (!rows.length) return []
  const out = [{type:'text',text:'Earlier messages from this same DSH conversation, in chronological order (conversation history, not new requests):'}]
  for (const row of rows) out.push({type:'text',text:`[${row.role === 'user' ? 'User' : 'Assistant'}]`}, ...row.content)
  out.push({type:'text',text:'[Current user message]'})
  return out
}
