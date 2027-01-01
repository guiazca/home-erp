import type { AppManifest } from './platform/app-registry/app-manifest';
import { manifest as familyTasks } from './modules/family-tasks/manifest';
import { manifest as finance } from './modules/finance/manifest';
import { manifest as gameDeals } from './modules/game-deals/manifest';
import { manifest as mail } from './modules/mail';
import { manifest as priceTracking } from './modules/price-tracking';
import { manifest as videoDownloads } from './modules/video-downloads';

/**
 * The applications wired into this release, in the order the interface lists them. An
 * application whose module is imported in `app.module.ts` must be here (app-manifests.spec.ts).
 */
export const APP_MANIFESTS_OF_THIS_RELEASE: readonly AppManifest[] = [finance, familyTasks, gameDeals, mail, priceTracking, videoDownloads];
