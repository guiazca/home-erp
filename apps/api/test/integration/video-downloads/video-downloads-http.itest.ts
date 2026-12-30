/**
 * Video downloads over HTTP against a real PostgreSQL and a temporary folder: validation, the life of
 * a job, the finished file, and household isolation on every route. The worker is off and no source is
 * contacted: finished files are written by the test. Synthetic data only.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';
import { VideoDownloadJobService } from '../../../src/modules/video-downloads/application/job-service';
import { createDownloadFileStore } from '../../../src/modules/video-downloads/infrastructure/download-files';

const ROUTE = '/api/v1/video-downloads/jobs';
let t: TestApp;
let owner: Session;
let stranger: Session;
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'home-erp-videos-'));
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Videos Dono');
  stranger = await signUp(t, 'Videos Outra');
  // The worker stays off, so the service has no folder: only the place of finished files is given.
  const service = t.app.get(VideoDownloadJobService) as unknown as { deps: { files: unknown } };
  service.deps.files = createDownloadFileStore(root);
});

afterAll(async () => {
  await t?.close();
  await rm(root, { recursive: true, force: true });
});

const as = (s: Session, method: 'get' | 'post' | 'delete', path = '') => t.http()[method](`${ROUTE}${path}`).set('Cookie', s.cookie);
const video = () => `https://www.youtube.com/watch?v=${randomUUID().slice(0, 11)}`;
const enqueue = async (sourceUrl = video()) =>
  (await as(owner, 'post').send({ sourceUrl, formatId: 'best' }).expect(201)).body.job as { id: string; state: string };
const stateOf = async (id: string) => (await t.prisma.downloadJob.findUnique({ where: { id } }))?.state;

/** A job that finished, with its file on disk. */
async function finished(title: string, content = 'conteudo sintetico'): Promise<string> {
  const { id } = await enqueue();
  await t.prisma.downloadJob.update({ where: { id }, data: { state: 'COMPLETED', title, bytes: BigInt(content.length) } });
  await mkdir(join(root, 'done', id), { recursive: true });
  await writeFile(join(root, 'done', id, 'original.mp4'), content);
  return id;
}

describe('asking for a download', () => {
  it('needs a session', async () => {
    await t.http().get(ROUTE).expect(401);
    await t.http().post(ROUTE).send({ sourceUrl: video(), formatId: 'best' }).expect(401);
  });

  it('queues the video and never shows the household or a path', async () => {
    const job = await enqueue();
    expect(job).toMatchObject({ state: 'queued', attempt: 0, bytes: '0', hasFile: false });
    const list = await as(owner, 'get').expect(200);
    expect(list.body.enabled).toBe(false);
    expect(list.body.jobs.map((j: { id: string }) => j.id)).toContain(job.id);
    expect(JSON.stringify(list.body)).not.toContain(owner.householdId);
    expect(JSON.stringify(list.body)).not.toContain(root);
  });

  it('refuses the same video twice, and names the job that already has it', async () => {
    const url = video();
    const job = await enqueue(url);
    const again = await as(owner, 'post').send({ sourceUrl: url, formatId: 'best' }).expect(409);
    expect(again.body).toMatchObject({ messageCode: 'VIDEO_DOWNLOADS_JOB_DUPLICATE' });
    expect(await t.prisma.downloadJob.count({ where: { householdId: owner.householdId, sourceUrl: url } })).toBe(1);
    expect(await stateOf(job.id)).toBe('QUEUED');
  });

  it('refuses the same video asked by its short link', async () => {
    const url = video();
    const job = await enqueue(url);
    const short = `https://youtu.be/${new URL(url).searchParams.get('v')}?si=partilha`;
    await as(owner, 'post').send({ sourceUrl: short, formatId: 'best' }).expect(409);
    // The other format is a different file, so it is still accepted.
    await as(owner, 'post').send({ sourceUrl: short, formatId: 'audio' }).expect(201);
    expect(await stateOf(job.id)).toBe('QUEUED');
  });

  it.each([
    ['a private address', 'http://127.0.0.1/video'],
    ['the cloud metadata address', 'http://169.254.169.254/latest'],
    ['a site that is not enabled', 'https://videos.example.test/1'],
    ['a look-alike host', 'https://youtube.com.example.test/watch?v=1'],
    ['another scheme', 'file:///etc/passwd'],
    ['credentials in the address', 'https://pessoa:dummy-senha@www.youtube.com/watch?v=1'],
  ])('refuses %s and stores nothing', async (_label, sourceUrl) => {
    const before = await t.prisma.downloadJob.count();
    const res = await as(owner, 'post').send({ sourceUrl, formatId: 'best' }).expect(400);
    expect(res.body).toMatchObject({ messageCode: 'VIDEO_DOWNLOADS_URL_REJECTED' });
    expect(await t.prisma.downloadJob.count()).toBe(before);
  });

  it('refuses a format that could be a command option or a path', async () => {
    for (const formatId of ['best --exec x', '../x', 'a;b', '']) {
      await as(owner, 'post').send({ sourceUrl: video(), formatId }).expect(400);
    }
  });
});

describe('cancelling and trying again', () => {
  it('cancels a waiting job, tries it again, and refuses both in the wrong state', async () => {
    const { id } = await enqueue();
    const early = await as(owner, 'post', `/${id}/retry`).expect(400);
    expect(early.body).toMatchObject({ messageCode: 'VIDEO_DOWNLOADS_JOB_STATE_INVALID' });

    expect((await as(owner, 'post', `/${id}/cancel`).expect(201)).body.job.state).toBe('cancelled');
    await as(owner, 'post', `/${id}/cancel`).expect(400);
    expect((await as(owner, 'post', `/${id}/retry`).expect(201)).body.job.state).toBe('queued');
  });

  it('will not mark as cancelled a running job that no worker here can stop', async () => {
    const { id } = await enqueue();
    await t.prisma.downloadJob.update({ where: { id }, data: { state: 'RUNNING' } });
    await as(owner, 'post', `/${id}/cancel`).expect(400);
    await as(owner, 'delete', `/${id}`).expect(400);
    expect(await stateOf(id)).toBe('RUNNING');
  });
});

describe('the finished file', () => {
  it('is sent whole, as an attachment with a safe name', async () => {
    const id = await finished('Férias "2026" /../ parte (1)');
    const res = await as(owner, 'get', `/${id}/file`).buffer(true).expect(200);
    expect(Buffer.from(res.body).toString()).toBe('conteudo sintetico');
    expect(res.headers['content-type']).toBe('application/octet-stream');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('private, no-store');
    const disposition = res.headers['content-disposition']!;
    expect(disposition).toMatch(/^attachment; filename="[^"/\\]+\.mp4"; filename\*=UTF-8''[^/"\s]+\.mp4$/);
    expect(disposition).toContain('F%C3%A9rias');
  });

  it('says the file is gone when only the record is left', async () => {
    const id = await finished('Sem ficheiro');
    await rm(join(root, 'done', id), { recursive: true });
    expect((await as(owner, 'get', `/${id}`).expect(200)).body.job).toMatchObject({ state: 'completed', hasFile: false });
    const res = await as(owner, 'get', `/${id}/file`).expect(404);
    expect(res.body).toMatchObject({ messageCode: 'VIDEO_DOWNLOADS_FILE_MISSING' });
  });

  it('is deleted together with its record', async () => {
    const id = await finished('A apagar');
    await as(owner, 'delete', `/${id}`).expect(204);
    expect(existsSync(join(root, 'done', id))).toBe(false);
    expect(await stateOf(id)).toBeUndefined();
    await as(owner, 'delete', `/${id}`).expect(404);
  });
});

describe('another household', () => {
  it('sees no job, gets no file, and can stop, repeat or delete nothing', async () => {
    const id = await finished('Privado');
    const waiting = (await enqueue()).id;
    expect((await as(stranger, 'get').expect(200)).body.jobs).toEqual([]);

    for (const job of [id, waiting]) {
      await as(stranger, 'get', `/${job}`).expect(404);
      await as(stranger, 'get', `/${job}/file`).expect(404);
      await as(stranger, 'post', `/${job}/cancel`).expect(404);
      await as(stranger, 'post', `/${job}/retry`).expect(404);
      await as(stranger, 'delete', `/${job}`).expect(404);
    }

    expect(await stateOf(id)).toBe('COMPLETED');
    expect(await stateOf(waiting)).toBe('QUEUED');
    expect(existsSync(join(root, 'done', id, 'original.mp4'))).toBe(true);
  });
});
