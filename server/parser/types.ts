import type Parser from 'web-tree-sitter';
import type { ImportRef, RawDecl } from '../schema';

export type SyntaxNode = Parser.SyntaxNode;

/**
 * A language plugin. To add a language: implement this interface, register it in
 * `parser/index.ts`, and add its grammar wasm to `scripts/build.mjs`. See CONTRIBUTING.md.
 */
export interface Extracted { decls: RawDecl[]; imports: ImportRef[]; reexports: ImportRef[] }

export interface LanguagePlugin {
  id: string;
  /** File extensions including the dot, e.g. ['.kt', '.kts'] */
  extensions: string[];
  /** Grammar file name inside `tree-sitter-wasms/out/` (e.g. 'tree-sitter-kotlin.wasm') */
  grammar: string;
  extract(root: SyntaxNode, source: string, file: string): Extracted;
}
