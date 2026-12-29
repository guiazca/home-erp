import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength, Matches, ValidateIf } from 'class-validator';
import { Auth, HouseholdId } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { PriceTrackingService } from './application/price-tracking.service';
import type { AlertRecord, NewObservation, TrackedItem, TrackedItemStatus } from './application/ports';
import { IsCurrencyCode } from '../../shared/validation';
import { ApiPriceWriteAllowed, ApiReadOnlyAllowed } from '../../platform/auth/session.guard';

/** Amounts travel as strings. A decimal does not survive JSON as a number. */
const MONEY = /^\d{1,14}(\.\d{1,6})?$/;

const KEY = /^[A-Za-z0-9_-]{8,80}$/;

export class AddItemDto {
  /** Checked for shape and allowed hosts only; the page is read later, by a job. */
  @IsString()
  @MaxLength(2048)
  url!: string;
}

export class RecordObservationDto {
  @IsString()
  @Matches(MONEY, { message: 'PRICE_TRACKING_PRICE_INVALID' })
  price!: string;

  @IsCurrencyCode()
  currency!: string;

  /** The same key records the price once, however many times the request is repeated. */
  @IsOptional()
  @Matches(KEY)
  idempotencyKey?: string;
}

export class SetStatusDto {
  @IsIn(['ACTIVE', 'PAUSED'])
  status!: TrackedItemStatus;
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

const toObservationView = (o: NewObservation): ObservationView => ({
  id: o.id,
  price: o.price,
  currency: o.currency,
  availability: o.availability,
  checkedAt: o.checkedAt.toISOString(),
  origin: o.origin,
});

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

export type AlertView = {
  id: string;
  itemId: string;
  reason: AlertRecord['reason'];
  price: string;
  currency: string;
  createdAt: string;
  readAt: string | null;
};

const toAlertView = (a: AlertRecord): AlertView => ({
  id: a.id,
  itemId: a.itemId,
  reason: a.reason,
  price: a.price,
  currency: a.currency,
  createdAt: a.createdAt.toISOString(),
  readAt: a.readAt?.toISOString() ?? null,
});

@Controller('price-tracking')
export class PriceTrackingController {
  constructor(private readonly service: PriceTrackingService) {}

  /** The household's alerts, newest first. Read and unread alerts both appear. */
  @Get('alerts')
  @ApiReadOnlyAllowed()
  async listAlerts(@HouseholdId() householdId: string): Promise<{ alerts: AlertView[] }> {
    const alerts = await this.service.listAlerts(householdId);
    return { alerts: alerts.map(toAlertView) };
  }

  @Patch('alerts/:id/read')
  async markAlertRead(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) alertId: string): Promise<{ alert: AlertView }> {
    const alert = await this.service.markAlertRead(householdId, alertId);
    if (!alert) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ALERT_NOT_FOUND' });
    return { alert: toAlertView(alert) };
  }

  @Get('items')
  @ApiReadOnlyAllowed()
  async list(@HouseholdId() householdId: string): Promise<{ items: TrackedItemView[] }> {
    const items = await this.service.listItems(householdId);
    return { items: items.map(toView) };
  }

  @Get('items/:id/observations')
  @ApiReadOnlyAllowed()
  async observations(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) itemId: string,
  ): Promise<{ observations: ObservationView[] }> {
    const history = await this.service.listObservations(householdId, itemId);
    if (!history) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    return {
      observations: history.map(toObservationView),
    };
  }

  /**
   * Registers a URL for tracking. Answers 202 with the item still pending: the first read
   * happens in a job (ADR-0053 §8). A URL already tracked answers 202 with its current item.
   */
  @Post('items')
  @HttpCode(202)
  async requestItem(
    @HouseholdId() householdId: string,
    @Body() body: AddItemDto,
  ): Promise<{ status: 'queued' | 'existing'; item: TrackedItemView }> {
    const result = await this.service.requestItem(householdId, body.url);
    if (result.status === 'rejected') {
      throw new BadRequestException({ messageCode: 'PRICE_TRACKING_URL_INVALID', reason: result.reason });
    }
    return { status: result.status, item: toView(result.item) };
  }

  /** Records a price reported by an AI client (ADR-0056). Appends to the history only. */
  @Post('items/:id/observations')
  @ApiPriceWriteAllowed()
  async recordObservation(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) itemId: string,
    @Body() body: RecordObservationDto,
  ): Promise<{ observation: ObservationView }> {
    const result = await this.service.recordObservation(householdId, itemId, body, {
      actorId: auth.userId,
      idempotencyKey: body.idempotencyKey ?? null,
    });
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    if (result.status === 'key-reused') throw new ConflictException({ messageCode: 'PRICE_TRACKING_KEY_REUSED' });
    if (result.status === 'invalid') {
      throw new BadRequestException({
        messageCode: result.reason === 'price' ? 'PRICE_TRACKING_PRICE_INVALID' : 'PRICE_TRACKING_CURRENCY_INVALID',
      });
    }
    return { observation: toObservationView(result.observation) };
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

  /**
   * Removes an item with its history and alerts. Only the household owner may do it (ADR-0053,
   * reversibility). Another household's item answers not found.
   */
  @Delete('items/:id')
  @HttpCode(204)
  async remove(
    @HouseholdId() householdId: string,
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) itemId: string,
  ): Promise<void> {
    if (auth.role !== 'OWNER') throw new ForbiddenException({ messageCode: 'PRICE_TRACKING_REMOVE_OWNER_ONLY' });
    const removed = await this.service.removeItem(householdId, itemId);
    if (!removed) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
  }

  /**
   * Tries a store that refused the automatic reading again, for this item and the others it stopped.
   * Answers 202: the reads happen in jobs. A store that is not limited is a conflict.
   */
  @Post('items/:id/retry-store')
  @HttpCode(202)
  async retryStore(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) itemId: string): Promise<{ item: TrackedItemView }> {
    const result = await this.service.retryStore(householdId, itemId);
    if (!result) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    if (result.status === 'paused') throw new ConflictException({ messageCode: 'PRICE_TRACKING_ITEM_PAUSED' });
    if (result.status === 'not-limited') throw new ConflictException({ messageCode: 'PRICE_TRACKING_STORE_NOT_LIMITED' });
    return { item: toView(result.item) };
  }

  /** Pauses (PAUSED) or resumes (ACTIVE) an item. A paused item is kept but never checked. */
  @Patch('items/:id/status')
  async setStatus(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) itemId: string,
    @Body() body: SetStatusDto,
  ): Promise<{ item: TrackedItemView }> {
    const result = await this.service.setStatus(householdId, itemId, body.status);
    if (!result) throw new NotFoundException({ messageCode: 'PRICE_TRACKING_ITEM_NOT_FOUND' });
    return { item: toView(result.item) };
  }
}
