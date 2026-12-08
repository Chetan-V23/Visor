import { defaultTreeAdapter, parse } from 'parse5'
import type { SourceRange, SymbolFile } from '@visor/protocol'
import { WebSourceFile } from './web-source-file'
import { SymbolFileBuilder } from './symbol-file'

function htmlRange(location: { startLine: number; startCol: number; endLine: number; endCol: number }): SourceRange {
  return { start: { line: location.startLine, column: location.startCol - 1 }, end: { line: location.endLine, column: location.endCol - 1 } }
}

export function extractHtml(file: string, text: string): SymbolFile {
  const lines = text.split(/\r\n?|\n/)
  const source = new WebSourceFile(new SymbolFileBuilder(file, 'html', file, text), {
    start: { line: 1, column: 0 }, end: { line: lines.length, column: lines.at(-1)?.length ?? 0 }
  })
  const document = parse(text, { sourceCodeLocationInfo: true })
  const pending = document.childNodes.map((node) => ({ node, inTemplate: false })).reverse()
  const links: { path: string; range: SourceRange }[] = []
  let hasBase = false
  while (pending.length) {
    const entry = pending.pop()
    if (!entry) break
    const { node, inTemplate } = entry
    if (!defaultTreeAdapter.isElementNode(node)) continue
    const template = node.tagName === 'template' && 'content' in node
    const children = template ? defaultTreeAdapter.getTemplateContent(node).childNodes : node.childNodes
    for (const child of [...children].reverse()) pending.push({ node: child, inTemplate: inTemplate || template })
    const location = node.sourceCodeLocation
    if (!location?.startTag) continue
    const attributes = new Map(node.attrs.map(({ name, value }) => [name, value]))
    const id = attributes.get('id')?.trim().replace(/\s+/g, ' ')
    const name = `<${node.tagName}${id ? `#${id}` : ''}>`
    const ownText = children.filter(defaultTreeAdapter.isTextNode).map((child) => child.value).join('')
    const content = [...node.attrs.map(({ name, value, prefix }) => `${prefix ? `${prefix}:` : ''}${name}=${JSON.stringify(value)}`), ownText]
      .filter(Boolean).join(' ')
    source.row(name, content, htmlRange(location))
    if (!inTemplate && node.namespaceURI === 'http://www.w3.org/1999/xhtml') {
      const href = attributes.get('href')?.trim()
      if (node.tagName === 'base' && attributes.has('href')) hasBase = true
      if (node.tagName === 'link' && href && attributes.get('rel')?.toLowerCase().split(/[\t\n\f\r ]+/).includes('stylesheet')) {
        links.push({ path: href, range: htmlRange(location.attrs?.href ?? location.startTag) })
      }
    }
  }
  if (!hasBase) for (const { path, range } of links) source.stylesheet(path, range)
  return source.result
}
