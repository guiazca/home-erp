import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { IsString, Matches, MaxLength } from 'class-validator';
import { HouseholdId } from '../../platform/auth/session.guard';
import { DownloadJobExecutor } from './application/job-executor';
import type { DownloadJobRecord } from './application/job-service';
import { VideoDownloadJobService } from './application/job-service';
import type { JobState } from './domain/job-state';

export class EnqueueJobDto {
  @IsString()
  @MaxLength(1000)
  sourceUrl!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,100}$/, { message: 'VIDEO_DOWNLOADS_FORMAT_INVALID' })
  formatId!: string;
}

/** Public shape of a job. The household id and the stored file path never leave the server. */
export type DownloadJobView = {
  id: string;
  sourceUrl: string;
  formatId: string;
  state: JobState;
  attempt: number;
  bytes: string;
  progress: number | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
};

function toView(job: DownloadJobRecord): DownloadJobView {
  return {
    id: job.id,
    sourceUrl: job.sourceUrl,
    formatId: job.formatId,
    state: job.state,
    attempt: job.attempt,
    bytes: job.bytes.toString(),
    progress: job.progress,
    failureReason: job.failureReason,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

@Controller('video-downloads/jobs')
export class VideoDownloadsController {
  constructor(
    private readonly service: VideoDownloadJobService,
    private readonly executor: DownloadJobExecutor,
  ) {}

  @Get()
  async list(@HouseholdId() householdId: string): Promise<{ jobs: DownloadJobView[] }> {
    const jobs = await this.service.list(householdId);
    return { jobs: jobs.map(toView) };
  }

  @Post()
  async enqueue(@HouseholdId() householdId: string, @Body() body: EnqueueJobDto): Promise<{ job: DownloadJobView }> {
    const result = await this.service.enqueue(householdId, body.sourceUrl, body.formatId);
    if (result.status === 'rejected' && result.reason === 'duplicate') {
      throw new ConflictException({ messageCode: 'VIDEO_DOWNLOADS_JOB_DUPLICATE', jobId: result.jobId });
    }
    if (result.status === 'rejected') {
      throw new BadRequestException({ messageCode: 'VIDEO_DOWNLOADS_URL_REJECTED', reason: result.reason });
    }
    return { job: toView(result.job) };
  }

  @Get(':id')
  async get(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) jobId: string): Promise<{ job: DownloadJobView }> {
    const job = await this.service.get(householdId, jobId);
    if (!job) throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_JOB_NOT_FOUND' });
    return { job: toView(job) };
  }

  @Post(':id/cancel')
  async cancel(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) jobId: string): Promise<{ job: DownloadJobView }> {
    const result = await this.service.cancel(householdId, jobId);
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_JOB_NOT_FOUND' });
    if (result.status === 'invalid-state' && result.state === 'running') {
      // Only an attempt this process runs can be stopped; a running job from another process is refused.
      const stopped = await this.executor.cancelRunning(householdId, jobId);
      const job = stopped.status === 'ok' ? await this.service.get(householdId, jobId) : null;
      if (job) return { job: toView(job) };
    }
    if (result.status === 'invalid-state') {
      throw new BadRequestException({ messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: result.state });
    }
    return { job: toView(result.job) };
  }

  @Post(':id/retry')
  async retry(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) jobId: string): Promise<{ job: DownloadJobView }> {
    const result = await this.service.retry(householdId, jobId);
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_JOB_NOT_FOUND' });
    if (result.status === 'invalid-state') {
      throw new BadRequestException({ messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: result.state });
    }
    return { job: toView(result.job) };
  }
}
