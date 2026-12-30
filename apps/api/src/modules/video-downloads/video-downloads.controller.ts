import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  StreamableFile,
} from '@nestjs/common';
import type { Response } from 'express';
import { IsString, Matches, MaxLength } from 'class-validator';
import { HouseholdId } from '../../platform/auth/session.guard';
import { DownloadJobExecutor } from './application/job-executor';
import type { DownloadJobRecord } from './application/job-service';
import { VideoDownloadJobService } from './application/job-service';
import type { JobState } from './domain/job-state';

/** Whether this server runs downloads: false when the worker is not switched on. */
export const DOWNLOADS_ENABLED = Symbol('DOWNLOADS_ENABLED');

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
  title: string | null;
  state: JobState;
  attempt: number;
  bytes: string;
  progress: number | null;
  failureReason: string | null;
  /** Whether the finished file can be fetched now. */
  hasFile: boolean;
  createdAt: string;
  updatedAt: string;
};

function toView(job: DownloadJobRecord, hasFile = false): DownloadJobView {
  return {
    id: job.id,
    sourceUrl: job.sourceUrl,
    formatId: job.formatId,
    title: job.title,
    state: job.state,
    attempt: job.attempt,
    bytes: job.bytes.toString(),
    progress: job.progress,
    failureReason: job.failureReason,
    hasFile,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

function encodeRfc5987(name: string): string {
  // A cut in the middle of a character pair would make encodeURIComponent throw.
  return encodeURIComponent(Buffer.from(name, 'utf8').toString('utf8')).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

@Controller('video-downloads/jobs')
export class VideoDownloadsController {
  constructor(
    private readonly service: VideoDownloadJobService,
    private readonly executor: DownloadJobExecutor,
    @Inject(DOWNLOADS_ENABLED) private readonly enabled: boolean,
  ) {}

  @Get()
  async list(@HouseholdId() householdId: string): Promise<{ jobs: DownloadJobView[]; enabled: boolean }> {
    const jobs = await this.service.listWithFiles(householdId);
    return { jobs: jobs.map(({ job, hasFile }) => toView(job, hasFile)), enabled: this.enabled };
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
    return { job: toView(job, await this.service.hasFile(job)) };
  }

  /** Always an attachment, never shown inline: the content comes from a third party. */
  @Get(':id/file')
  async file(
    @HouseholdId() householdId: string,
    @Param('id', ParseUUIDPipe) jobId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const result = await this.service.file(householdId, jobId);
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_JOB_NOT_FOUND' });
    if (result.status === 'no-file') throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_FILE_MISSING' });
    const ascii = result.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%]/g, '_');
    response.set({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      // The proxy would otherwise copy the whole video to its temporary area, which lives in memory.
      'X-Accel-Buffering': 'no',
    });
    return new StreamableFile(result.file.open(), {
      type: 'application/octet-stream',
      length: result.file.bytes,
      disposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(result.name)}`,
    });
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@HouseholdId() householdId: string, @Param('id', ParseUUIDPipe) jobId: string): Promise<void> {
    const result = await this.service.remove(householdId, jobId);
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_JOB_NOT_FOUND' });
    if (result.status === 'invalid-state') {
      throw new BadRequestException({ messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: result.state });
    }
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
    if (result.status === 'duplicate') throw new ConflictException({ messageCode: 'VIDEO_DOWNLOADS_JOB_DUPLICATE' });
    if (result.status === 'not-found') throw new NotFoundException({ messageCode: 'VIDEO_DOWNLOADS_JOB_NOT_FOUND' });
    if (result.status === 'invalid-state') {
      throw new BadRequestException({ messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID', state: result.state });
    }
    return { job: toView(result.job) };
  }
}
