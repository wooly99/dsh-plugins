import { parser } from '@lezer/markdown'

// DSH's Markdown file opener expects a path, not a file: URI. It decodes the
// path once and understands #Lstart-Lend. No path lookup or opening happens here.
export function normalizeLocalFileDestination(raw) {
  const s = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw
  const uri = /^file:(?:\/\/([^/\\?#]*))?(\/[^?#]*)(?:#(.*))?$/i.exec(s)
  if (!uri || (uri[1] && uri[1].toLowerCase() !== 'localhost') || /[\u0000-\u001f\u007f]/.test(s)) return null
  let path, fragment = uri[3]
  try { path = decodeURIComponent(uri[2]) } catch { return null }
  if (/[\u0000-\u001f\u007f]/.test(path) || /^[\\/]{2}/.test(path) || /^\/[a-z]:(?![\\/])/i.test(path)) return null
  const win = /^\/[a-z]:[\\/]/i.test(path)
  // Markdown escapes around balanced parentheses, distinct from Windows separators.
  if (!/^\/[a-z]:\\/i.test(path)) path = path.replace(/\\([()])/g, '$1')
  if (win) path = path.slice(1).replaceAll('\\', '/')
  if (!path || path === '/' || /^[a-z]:\/\//i.test(path)) return null
  const suffix = fragment == null && /:(\d+)(?::\d+)?(?:-(\d+)(?::\d+)?)?$/.exec(path)
  const lines = suffix || (fragment && /^L(\d+)(?:C\d+|:\d+)?(?:-L?(\d+)(?:C\d+|:\d+)?)?$/i.exec(fragment))
  if (lines && +lines[1] > 0 && (!lines[2] || +lines[2] >= +lines[1])) {
    if (suffix) path = path.slice(0, suffix.index)
    fragment = `L${lines[1]}${lines[2] ? '-L' + lines[2] : ''}`
  }
  return '<' + path.replace(/[%#?<>\\|]/g, encodeURIComponent) + (fragment ? '#' + fragment.replace(/[<>\\|\s]/g, encodeURIComponent) : '') + '>'
}

export function normalizeFileLinks(markdown) {
  if (!/file:\//i.test(markdown)) return markdown
  let offset = 0, pieces = []
  function replace(from, to) {
    const destination = normalizeLocalFileDestination(markdown.slice(from, to))
    if (destination && from >= offset) { pieces.push(markdown.slice(offset, from), destination); offset = to }
  }
  parser.parse(markdown).iterate({enter(n) {
    if (n.name === 'Autolink') {
      const dest = normalizeLocalFileDestination(markdown.slice(n.from+1,n.to-1))
      if (dest) {
        const path = dest.slice(1, -1).split('#')[0], name = (path.split('/').pop() || path).replace(/[\\[\]`*_<>]/g, '\\$&')
        pieces.push(markdown.slice(offset,n.from), `[${name}](${dest})`); offset=n.to
      }
    } else if (n.name === 'URL' && ['Link','Image','LinkReference'].includes(n.node.parent?.name)) {
      replace(n.from, n.to)
    } else if ((n.name === 'Link' || n.name === 'Image') && markdown[n.to-1] === ']' && /^\(file:\//i.test(markdown.slice(n.to, n.to+8))) {
      // Unescaped spaces make a local URI invalid CommonMark. Only repair one
      // balanced, single-line destination following an actual parsed label.
      let depth = 1
      for (let i=n.to+1; i<markdown.length && i-n.to<=8192 && !/[\r\n]/.test(markdown[i]); ++i) {
        if (markdown[i] === '\\') { i++; continue }
        if (markdown[i] === '(') depth++
        if (markdown[i] === ')' && --depth === 0) { replace(n.to+1, i); break }
      }
    }
  }})
  return pieces.length ? pieces.join('') + markdown.slice(offset) : markdown
}
