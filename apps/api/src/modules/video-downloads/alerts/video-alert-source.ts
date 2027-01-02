import type { AlertCollectContext, AlertDraft, AlertSource } from '../../../platform/alerts/alert-source';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { VIDEO_FAILED_DAYS, videoFailedDrafts } from './video-alert-drafts';

/** Video downloads' source: the downloads that failed for good, lately. */
export class VideoAlertSource implements AlertSource {
  readonly app = 'video-downloads';

  constructor(private readonly prisma: Pick<PrismaService, 'downloadJob'>) {}

  async collect({ householdId, now }: AlertCollectContext): Promise<AlertDraft[]> {
    const since = new Date(now.getTime() - VIDEO_FAILED_DAYS * 86_400_000);
    const rows = await this.prisma.downloadJob.findMany({
      where: { householdId, state: 'FAILED', updatedAt: { gte: since } },
      select: { id: true, title: true, sourceUrl: true, updatedAt: true },
    });
    return videoFailedDrafts(rows, now);
  }
}
