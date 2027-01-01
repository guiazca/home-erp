import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { IsIn, IsOptional, IsString } from 'class-validator';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { ApiFamilyTasksAllowed, Auth, HouseholdId } from '../../platform/auth/session.guard';
import { FamilyTasksService, type TaskActor, type TaskList, type TaskView } from './family-tasks.service';

export class TaskTitleDto {
  /** Length and content are checked by the service, which answers with this application's own code. */
  @IsString()
  title!: string;
}

export class TaskStatusDto {
  @IsIn(['PLANNED', 'DONE'])
  status!: 'PLANNED' | 'DONE';
}

export class ListTasksDto {
  @IsOptional()
  @IsIn(['recent', 'all'])
  done?: 'recent' | 'all';
}

const actorOf = (auth: AuthenticatedContext): TaskActor => ({
  householdId: auth.householdId,
  userId: auth.userId,
  ai: auth.apiReadOnly === true,
});

/** An AI credential lists, creates and changes the state. Text changes and removals are for a person, on the web. */
@Controller('family-tasks')
export class FamilyTasksController {
  constructor(private readonly tasks: FamilyTasksService) {}

  @Get()
  @ApiFamilyTasksAllowed()
  list(@HouseholdId() householdId: string, @Query() query: ListTasksDto): Promise<TaskList> {
    return this.tasks.list(householdId, query.done === 'all');
  }

  @Post()
  @ApiFamilyTasksAllowed()
  async create(
    @Auth() auth: AuthenticatedContext,
    @Body() body: TaskTitleDto,
  ): Promise<{ status: 'created' | 'existing'; task: TaskView }> {
    const result = await this.tasks.create(actorOf(auth), body.title);
    if (!result) throw new BadRequestException({ messageCode: 'FAMILY_TASKS_TITLE_INVALID' });
    return result;
  }

  @Post(':id/status')
  @HttpCode(200)
  @ApiFamilyTasksAllowed()
  async setStatus(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TaskStatusDto,
  ): Promise<{ task: TaskView }> {
    return { task: this.orRefuse(await this.tasks.setStatus(actorOf(auth), id, body.status)) };
  }

  @Patch(':id')
  async rename(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: TaskTitleDto,
  ): Promise<{ task: TaskView }> {
    const result = await this.tasks.rename(actorOf(auth), id, body.title);
    if (result === 'invalid') throw new BadRequestException({ messageCode: 'FAMILY_TASKS_TITLE_INVALID' });
    return { task: this.orRefuse(result) };
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    if (!(await this.tasks.remove(actorOf(auth), id))) throw new NotFoundException({ messageCode: 'FAMILY_TASKS_NOT_FOUND' });
  }

  private orRefuse(result: TaskView | 'duplicate' | null): TaskView {
    if (result === 'duplicate') throw new ConflictException({ messageCode: 'FAMILY_TASKS_DUPLICATE' });
    if (!result) throw new NotFoundException({ messageCode: 'FAMILY_TASKS_NOT_FOUND' });
    return result;
  }
}
