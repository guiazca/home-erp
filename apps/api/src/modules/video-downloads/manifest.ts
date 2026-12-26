import type { AppManifest } from '../../platform/app-registry/app-manifest';

/** What the platform needs to know about this application (ADR-0052, ADR-0059). */
export const manifest: AppManifest = { key: 'video-downloads', dependsOn: [] };
