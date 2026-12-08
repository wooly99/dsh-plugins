// Display data only: never interpret a shell expression or send raw command lines to Remote.
export function displayFileName(path) {
  if (typeof path !== 'string' || path.length > 4096 || /\p{C}/u.test(path) || /^[a-z][\w+.-]*:\/\//i.test(path)) return undefined
  const name = path.split(/[\\/]/).at(-1)
  return name && name !== '.' && name !== '..' && name.length <= 96 && /^[\p{L}\p{M}\p{N} _+.()\[\]@#-]+$/u.test(name) ? name : undefined
}

const verbs = new Map(Object.entries({
  'remove-item':'删除', rm:'删除', del:'删除', erase:'删除', unlink:'删除',
  'get-content':'读取', cat:'读取', 'get-childitem':'列出目录', ls:'列出目录', dir:'列出目录',
}))
// A free-form title (or the first word of an unknown script) is not a safe program label.
const programs = new Set('git npm npx pnpm yarn bun node python python3 py pwsh powershell cmd bash sh rg grep curl dotnet cargo go copy-item move-item new-item set-content add-content get-location test-path resolve-path select-string'.split(' '))
const program = /^([a-z][\w.-]{0,47})(?=\s|$)/i
const pipe = /\s*\|\s*/
// A single literal file, optionally with an explicit path switch. No patterns, interpolation,
// shell operators, extra arguments, registry paths, or dry runs can masquerade as a deletion.
const pathArg = /^(?:(-LiteralPath|-Path|--)\s+)?(?:'([^']+)'|"([^"]+)"|([^\s'"]+))$/i
function fileArg(args) {
  const m = args.match(pathArg)
  if (!m) return
  const path = m[2] ?? m[3] ?? m[4]
  if (/^[-~]|[?*|&;<>$`%{}]/.test(path) || (m[4] && (/^[@#]/.test(path) || /[(),]/.test(path)))) return
  if ((m[1]?.toLowerCase() !== '-literalpath' && /[\[\]]/.test(path)) || /:/.test(path.replace(/^[A-Za-z]:[\\/]/, ''))) return
  const leaf = displayFileName(path)
  if (!leaf) return
  const shown = path === leaf ? leaf : `…/${leaf}`
  return {leaf, preview:[m[1], /\s/.test(shown) ? `'${shown}'` : shown].filter(Boolean).join(' ')}
}

// Prefer an accurate program name over guessing what a script or compound command did.
export function commandDisplay(raw) {
  if (typeof raw !== 'string') return
  const command = raw.slice(0,8192).trim(), name = command.match(program)?.[1]
  if (!name) return
  const key = name.toLowerCase(), verb = verbs.get(key), args = command.slice(name.length).trim()
  if (!verb && !programs.has(key.replace(/\.exe$/, ''))) return
  // Never interpret truncated or multiline text as a single operation.
  if (raw.length > 8192 || /\p{C}/u.test(command)) return {description:`执行 ${name}`, command:`${name} …`}
  const simple = !/[;&|<>]/.test(args)
  if (simple && verb) {
    const fileArgs = key === 'remove-item' ? args.replace(/^-Force\s+|\s+-Force$/gi, '') : args
    const f = fileArg(fileArgs)
    if (f) return {description:`${verb} ${f.leaf}`, command:[name,f.preview,...(fileArgs !== args ? ['-Force'] : [])].join(' ')}
    if (verb === '列出目录' && /^(?:-Force|-a|-l|-la|-al)?$/i.test(args)) return {description:'列出当前目录', command:[name,args].filter(Boolean).join(' ')}
  }
  // Common inventory command: the projection changes the columns, not the directory being listed.
  if (key === 'get-childitem' && /^(?:-Force\s*)?\|\s*Select-Object(?:\s+[\w, ]+)?$/i.test(args)) {
    const [list,projection] = command.split(pipe)
    return {description:'列出当前目录', command:`${list} | Select-Object${/\s/.test(projection) ? ' …' : ''}`}
  }
  // Expose command names, not arbitrary arguments (which may be tokens, scripts, URLs or file bodies).
  const sub = simple && key === 'git' && args.match(/^(status|diff|show|log|branch|add|commit|checkout|switch|fetch|pull|push|merge|restore)(?=\s|$)/i)?.[1]
  const summary = sub ? `${name} ${sub}` : name
  return {description:`执行 ${summary}`, command:args && args !== sub ? `${summary} …` : summary}
}
