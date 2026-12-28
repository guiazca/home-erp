import type { SourceProvider } from './domain/source-url';

/** Sources the owner approved for this instance. Each one is still subject to the terms of its platform. */
export const ENABLED_PROVIDERS: ReadonlySet<SourceProvider> = new Set<SourceProvider>(['youtube', 'instagram']);
