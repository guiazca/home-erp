import type { AlertCollectContext, AlertDraft, AlertSource } from '../../../platform/alerts/alert-source';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { PRICE_ALERT_DAYS, priceAlertDrafts } from './price-alert-drafts';

/** Price tracking's source: the unread price alerts of the household, from the last week. */
export class PriceAlertSource implements AlertSource {
  readonly app = 'price-tracking';

  constructor(private readonly prisma: Pick<PrismaService, 'priceTrackingAlert'>) {}

  async collect({ householdId, now }: AlertCollectContext): Promise<AlertDraft[]> {
    const since = new Date(now.getTime() - PRICE_ALERT_DAYS * 86_400_000);
    const rows = await this.prisma.priceTrackingAlert.findMany({
      where: { householdId, readAt: null, createdAt: { gte: since } },
      select: {
        id: true,
        itemId: true,
        reason: true,
        price: true,
        currency: true,
        createdAt: true,
        item: { select: { name: true, sourceUrl: true } },
      },
    });
    return priceAlertDrafts(
      rows.map((r) => ({
        id: r.id,
        itemId: r.itemId,
        reason: r.reason,
        price: r.price.toString(),
        currency: r.currency,
        createdAt: r.createdAt,
        name: r.item.name,
        sourceUrl: r.item.sourceUrl,
      })),
      now,
    );
  }
}
