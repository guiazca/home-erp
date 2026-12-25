import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Matches, ValidateIf, IsString } from 'class-validator';
import { HouseholdId } from '../../platform/auth/session.guard';
import { PriceTrackingService } from './application/price-tracking.service';
import type { NewObservation, TrackedItem } from './application/ports';
import { IsCurrencyCode } from '../../shared/validation';

/** Amounts travel as strings. A decimal does not survive JSON as a number. */
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

export class RecordObservationDto {
  @IsString()
  @Matches(MONEY, { message: 'PRICE_TRACKING_PRICE_INVALID' })
  price!: string;

  @IsCurrencyCode()
  currency!: string;
}

export class SetTargetDto {
  /** null together with targetCurrency clears the target. */
  @ValidateIf((o: SetTargetDto) => o.targetPrice !== null)
  @IsString()
  @Matches(MONEY, { message: 'PRICE_TRACKING_TARGET_INVALID' })
  targetPrice!: string | null;

  @ValidateIf((o: SetTargetDto) => o.targetCurrency !== null)
  @IsCurrencyCode()
  targetCurrency!: string | null;
}

/** Public shape of a tracked item. The household id never leaves the server. */
export type TrackedItemView = Omit<TrackedItem, 'householdId' | 'storeKey' | 'createdAt'>;

function toView(item: TrackedItem): TrackedItemView {
  const { householdId: _household, storeKey: _store, createdAt: _created, ...view } = item;
  return view;
}

export type ObservationView = {
  id: string;
  price: string;
  currency: string;
  availability: NewObservation['availability'];
  checkedAt: string;
  origin: NewObservation['origin'];
};

@Controller('price-tracking')
export class PriceTrackingController {
  constructor(private readonly service: PriceTrackingService) {}

  @Get('items')
  async list(@HouseholdId() householdId: string): Promise<{ items: TrackedItemView[] }> {
    const items = await this.service.listItems(householdId);
    return { items: items.map(toView) };
  }

  @Get('items/:id/observations')
  async observations(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) itemId: string,
  ): Promise<{ observations: ObservationView[] }> {
    const history = await this.service.listObservations(householdId, itemId);
    if (!history) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    return {
      observations: history.map((o) => ({
        id: o.id,
        price: o.price,
        currency: o.currency,
        availability: o.availability,
        checkedAt: o.checkedAt.toISOString(),
        origin: o.origin,
      })),
    };
  }

  /** Records a price reported by an AI client (ADR-0056). Appends to the history only. */
  @Post('items/:id/observations')
  async recordObservation(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) itemId: string,
    @Body() body: RecordObservationDto,
  ): Promise<{ observation: ObservationView }> {
    const result = await this.service.recordObservation(householdId, itemId, body.price, body.currency);
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    if (result.status === 'invalid') {
      throw new BadRequestException({
        messageCode: result.reason === 'price' ? 'PRICE_TRACKING_PRICE_INVALID' : 'PRICE_TRACKING_CURRENCY_INVALID',
      });
    }
    const o = result.observation;
    return {
      observation: {
        id: o.id,
        price: o.price,
        currency: o.currency,
        availability: o.availability,
        checkedAt: o.checkedAt.toISOString(),
        origin: 'ai',
      },
    };
  }

  @Patch('items/:id/target')
  async setTarget(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) itemId: string,
    @Body() body: SetTargetDto,
  ): Promise<{ item: TrackedItemView }> {
    const result = await this.service.setTarget(householdId, itemId, body.targetPrice, body.targetCurrency);
    if (!result) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    if (result.status === 'invalid') throw new BadRequestException({ messageCode: 'PRICE_TRACKING_TARGET_INVALID', reason: result.reason });
    return { item: toView(result.item) };
  }
}
