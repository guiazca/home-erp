/**
 * Minimal typings for the ESM-only `unpdf` package, which the CommonJS build with
 * `moduleResolution: node` cannot read (issue #282). Only the call used is declared.
 */
declare module 'unpdf' {
  export interface DocumentProxy {
    numPages: number;
  }
  export function getDocumentProxy(data: Uint8Array): Promise<DocumentProxy>;
  export function extractText(
    data: Uint8Array | DocumentProxy,
    options?: { mergePages?: boolean },
  ): Promise<{ text: string; totalPages: number }>;
}
