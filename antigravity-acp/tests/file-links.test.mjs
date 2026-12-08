import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeFileLinks, normalizeLocalFileDestination } from '../file-links.js'

test('local Markdown destinations become native paths with spaces, Unicode, parentheses and line numbers', () => {
  const md = '[报告](file:///D:/项目/a%20(1).md#L2-L5 "标题")\n[old](file:///C:/Example/My report (2).md)\n\n[ref]: <file://localhost/C:/My Documents/说明.md>'
  assert.equal(normalizeFileLinks(md), '[报告](<D:/项目/a (1).md#L2-L5> "标题")\n[old](<C:/Example/My report (2).md>)\n\n[ref]: <C:/My Documents/说明.md>')
  assert.equal(normalizeFileLinks('<file:///D:/doc/My%20report.md>'), '[My report.md](<D:/doc/My report.md>)')
  assert.equal(normalizeLocalFileDestination('file:///C:/100%25%20C%23.md:9'), '<C:/100%25 C%23.md#L9>')
})

test('only real Markdown links change; no code, ordinary destinations or remote/device paths are rewritten', () => {
  const link='[示例](file:///C:/foo.md)', protectedText='`'+link+'`\n\n```md\n'+link+'\n```\n\n> ~~~\n> '+link+'\n> ~~~\n\n[ref](<docs/My file.md>) [site](https://example.test/report)'
  assert.equal(normalizeFileLinks(protectedText+'\n\n'+link), protectedText+'\n\n[示例](<C:/foo.md>)')
  for(const url of ['file://server/share/a','file:////server/a','file:///%5Cserver/a','file:///%2Fserver/a','file:///C:/x%00.md','file:///C:/bad%','file://localhost:8000/a','javascript:alert(1)']) assert.equal(normalizeLocalFileDestination(url),null,url)
})
