import type { SourceRange, SymbolFile } from '@visor/protocol'
import { digest, type SymbolFileBuilder } from './symbol-file'

export class WebSourceFile {
  private readonly id: string
  private readonly occurrences = new Map<string, number>()

  constructor(private readonly graph: SymbolFileBuilder, range: SourceRange) {
    this.id = graph.module(range)
  }

  get result(): SymbolFile { return this.graph.result }

  row(name: string, content: string, range: SourceRange): void {
    const occurrence = (this.occurrences.get(name) ?? 0) + 1
    this.occurrences.set(name, occurrence)
    const preview = content.replace(/\s+/g, ' ').trim()
    this.result.symbols.push({
      id: `${this.id}.${JSON.stringify(name)}#${occurrence}`,
      name, kind: 'property', ownerId: this.id, language: this.graph.language,
      type: preview ? (preview.length > 160 ? `${preview.slice(0, 157)}...` : preview) : null,
      initializerHash: digest(content.replace(/\r\n?/g, '\n')),
      locations: [{ file: this.graph.file, range, role: 'definition' }]
    })
  }

  stylesheet(path: string, range: SourceRange): void {
    this.result.references.push({ from: this.id, name: path, kind: 'imports', range, module: path })
  }
}
