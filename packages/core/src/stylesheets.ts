import type Parser from 'web-tree-sitter'
import type { SymbolFile } from '@visor/protocol'
import { sourceRange, type SymbolFileBuilder, type Syntax } from './symbol-file'
import { WebSourceFile } from './web-source-file'

export function parseCss(parser: Parser, text: string): Parser.Tree {
  const importsOutsideStringsAndComments = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|@import(?=[\s"'(/]|$)/gi
  return parser.parse(text.replace(importsOutsideStringsAndComments, (token) => token.startsWith('@') ? token.toLowerCase() : token))
}

function importPath(node: Syntax): string | undefined {
  if (node.type === 'string_value') return node.text.slice(1, -1)
  if (node.type !== 'call_expression') return undefined
  const match = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^'"()\s]+))\s*\)$/i.exec(node.text)
  return match?.[1] ?? match?.[2] ?? match?.[3]
}

export function extractCss(root: Syntax, graph: SymbolFileBuilder): SymbolFile {
  const source = new WebSourceFile(graph, { start: { line: 1, column: 0 }, end: sourceRange(root).end })
  const pending = root.namedChildren.map((node) => ({ node, context: '' })).reverse()
  while (pending.length) {
    const entry = pending.pop()
    if (!entry) break
    const { node, context } = entry
    if (node.type === 'comment' || node.type === 'declaration') continue
    const block = node.namedChildren.find((child) => child.type === 'block' || child.type === 'keyframe_block_list')
    const selector = node.namedChildren.find((child) => child.type === 'selectors')
    const header = (selector?.text ?? node.text.slice(0, block ? block.startIndex - node.startIndex : undefined))
      .replace(/;$/, '').replace(/[\t\n\f\r]+/g, ' ').trim()
    if (!header) continue
    const name = context ? `${context} / ${header}` : header
    const declarations = block?.namedChildren.filter((child) => child.type === 'declaration') ?? []
    const content = declarations.map((declaration) => declaration.text.trim().replace(/;$/, '')).join('; ')
    source.row(name, content, sourceRange(node))
    if (node.type === 'import_statement' && !context) {
      const argument = node.namedChildren.find((child) => child.type !== 'comment')
      const path = argument && importPath(argument)
      if (path && argument) source.stylesheet(path, sourceRange(argument))
    }
    if (block) for (const child of [...block.namedChildren].reverse()) pending.push({ node: child, context: name })
  }
  return source.result
}
