import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';
import type { AuthenticatedContext } from '../auth/auth.service';
import { AllowedForReadOnly, Auth } from '../auth/session.guard';
import { AlertsService } from './alerts.service';

export class MarkReadDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  ids!: string[];
}

/**
 * The alerts of the person signed in. Not open to AI credentials: an alert reaches the person, not an assistant.
 * Reading is for the person themselves, so a viewer may mark alerts too.
 */
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(@Auth() auth: AuthenticatedContext) {
    return this.alerts.list(auth.householdId, auth.userId);
  }

  @Post('read')
  @AllowedForReadOnly()
  @HttpCode(204)
  async markRead(@Auth() auth: AuthenticatedContext, @Body() body: MarkReadDto): Promise<void> {
    await this.alerts.markRead(auth.householdId, auth.userId, body.ids);
  }
}
