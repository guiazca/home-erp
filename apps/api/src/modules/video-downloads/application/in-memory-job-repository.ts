import type { JobState } from '../domain/job-state';
import type { DownloadJobPatch, DownloadJobRecord, DownloadJobRepository } from './job-service';

/** Reference implementation for tests. Keeps the household filter on every read and write. */
export class InMemoryDownloadJobRepository implements DownloadJobRepository {
  readonly jobs = new Map<string, DownloadJobRecord>();

  list(householdId: string): Promise<DownloadJobRecord[]> {
    return Promise.resolve([...this.jobs.values()].filter((j) => j.householdId === householdId));
  }

  find(householdId: string, jobId: string): Promise<DownloadJobRecord | null> {
    const job = this.jobs.get(jobId);
    return Promise.resolve(job && job.householdId === householdId ? job : null);
  }

  insert(record: DownloadJobRecord): Promise<void> {
    this.jobs.set(record.id, { ...record });
    return Promise.resolve();
  }

  update(householdId: string, jobId: string, patch: DownloadJobPatch): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job && job.householdId === householdId) this.jobs.set(jobId, { ...job, ...patch });
    return Promise.resolve();
  }

  transition(householdId: string, jobId: string, from: JobState, patch: DownloadJobPatch): Promise<boolean> {
    const job = this.jobs.get(jobId);
    if (!job || job.householdId !== householdId || job.state !== from) return Promise.resolve(false);
    this.jobs.set(jobId, { ...job, ...patch });
    return Promise.resolve(true);
  }

  remove(householdId: string, jobId: string, from: JobState): Promise<boolean> {
    const job = this.jobs.get(jobId);
    if (!job || job.householdId !== householdId || job.state !== from) return Promise.resolve(false);
    return Promise.resolve(this.jobs.delete(jobId));
  }
}
