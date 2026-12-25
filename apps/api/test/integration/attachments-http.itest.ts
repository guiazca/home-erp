/**
 * Attachments of contracts and bills over HTTP (issue #284). Synthetic data only.
 * The storage lives in a temporary directory, so nothing is written under data/.
 */
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const PDF = Buffer.from('%PDF-1.4\n% contrato fictício de teste\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fictício')]);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** What an upload leaves behind: rows for the household and files in this test's storage directory. */
const storedState = async () => ({
  fileObjects: await t.prisma.fileObject.count({ where: { householdId: owner.householdId } }),
  attachments: await t.prisma.attachment.count({ where: { contractId, file: { householdId: owner.householdId } } }),
  filesOnDisk: readdirSync(storageDir, { recursive: true }).length,
});

let t: TestApp;
let storageDir: string;
let owner: Session;
let other: Session;
let contractId: string;
let billId: string;

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'home-erp-attach-'));
  process.env.STORAGE_DIR = storageDir;
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Anexos Dono');
  other = await signUp(t, 'Anexos Outra');
  const providers = t.app.get(ProvidersService, { strict: false });
  const provider = await providers.create(owner.householdId, { name: 'Operadora Ficticia', serviceType: 'telecom' });
  const contract = await t.app.get(ContractsService, { strict: false }).create(owner.householdId, {
    providerId: provider.id,
    name: 'Internet',
    currency: 'EUR',
    startDate: '2026-01-01',
    contractedAmount: '39.90',
  });
  contractId = contract.id;
  const bill = await t.app.get(BillsService, { strict: false }).create(owner.householdId, {
    providerId: provider.id,
    contractId,
    currency: 'EUR',
    totalAmount: '39.90',
    periodStart: day('2026-10-01'),
    periodEnd: day('2026-10-31'),
    issueDate: day('2026-10-31'),
    dueDate: day('2026-11-05'),
  });
  billId = bill.id;
});

afterAll(async () => {
  await t.close();
  rmSync(storageDir, { recursive: true, force: true });
  delete process.env.STORAGE_DIR;
});

const upload = (session: Session, path: string, body: Buffer, type: string, name = 'fatura-ficticia.pdf') =>
  t
    .http()
    .post(`/api/v1${path}`)
    .set('Cookie', session.cookie)
    .set('Content-Type', type)
    .set('X-File-Name', encodeURIComponent(name))
    .send(body);

describe('upload', () => {
  it('stores the original with its hash, size and real type, and returns metadata only', async () => {
    const res = await upload(
      owner,
      `/finance/contracts/${contractId}/attachments?label=Contrato%20assinado`,
      PDF,
      'application/pdf',
    ).expect(201);

    expect(res.body).toMatchObject({ mimeType: 'application/pdf', sizeBytes: PDF.length, sha256: sha(PDF), label: 'Contrato assinado' });
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    // The stored key is the server's, never the uploaded name.
    const file = await t.prisma.fileObject.findFirstOrThrow({ where: { householdId: owner.householdId, sha256: sha(PDF) } });
    expect(file.storageKey).not.toContain('fatura');
    expect(file.originalName).toBe('fatura-ficticia.pdf');
  });

  it('records the action in the audit trail without the content or the name', async () => {
    const events = await t.prisma.auditEvent.findMany({ where: { householdId: owner.householdId, action: 'attachment.added' } });
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      expect(e.reason).toMatch(/^attachment=\S+ (application\/pdf|image\/png) \d+ bytes sha256=[0-9a-f]{64}$/);
      expect(e.reason).not.toContain('fictício');
      expect(e.reason).not.toContain('fatura-ficticia');
    }
  });

  it('accepts a PNG on a bill', async () => {
    const res = await upload(owner, `/finance/bills/${billId}/attachments`, PNG, 'image/png', 'foto.png').expect(201);
    expect(res.body).toMatchObject({ mimeType: 'image/png', sha256: sha(PNG) });
  });

  it('refuses content that is not the declared type, and leaves no file behind', async () => {
    const before = await storedState();
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    await upload(owner, `/finance/contracts/${contractId}/attachments`, html, 'application/pdf').expect(400);
    await upload(owner, `/finance/contracts/${contractId}/attachments`, PNG, 'application/pdf').expect(400);
    // A refused upload must not leave a file object, an attachment or a file on disk (senior review L4-05).
    expect(await storedState()).toEqual(before);
  });

  it('refuses a type it does not accept, an empty body and a missing name, and stores nothing', async () => {
    const before = await storedState();
    await upload(owner, `/finance/contracts/${contractId}/attachments`, Buffer.from('x'), 'text/html').expect(415);
    await upload(owner, `/finance/contracts/${contractId}/attachments`, Buffer.alloc(0), 'application/pdf').expect(400);
    await t
      .http()
      .post(`/api/v1/finance/contracts/${contractId}/attachments`)
      .set('Cookie', owner.cookie)
      .set('Content-Type', 'application/pdf')
      .send(PDF)
      .expect(400);
    expect(await storedState()).toEqual(before);
  });

  it('refuses a file over the size limit', async () => {
    const big = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024)]);
    const res = await upload(owner, `/finance/contracts/${contractId}/attachments`, big, 'application/pdf');
    expect(res.status).toBe(413);
  });
});

describe('listing and download', () => {
  it('lists the attachments of a contract without their content', async () => {
    const res = await t.http().get(`/api/v1/attachments?contractId=${contractId}`).set('Cookie', owner.cookie).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ originalName: 'fatura-ficticia.pdf', mimeType: 'application/pdf', sha256: sha(PDF) });
    expect(res.body[0]).not.toHaveProperty('storageKey');
    expect(res.body[0]).not.toHaveProperty('bytes');
  });

  it('downloads the exact bytes as an attachment, never rendered inline', async () => {
    const list = await t.http().get(`/api/v1/attachments?contractId=${contractId}`).set('Cookie', owner.cookie).expect(200);
    const res = await t
      .http()
      .get(`/api/v1/attachments/${list.body[0].id}/download`)
      .set('Cookie', owner.cookie)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(Buffer.compare(res.body as Buffer, PDF)).toBe(0);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''fatura-ficticia\.pdf$/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('refuses a download whose bytes no longer match the recorded hash', async () => {
    const attachment = await t.prisma.attachment.findFirstOrThrow({ where: { contractId } });
    await t.prisma.fileObject.update({ where: { id: attachment.fileId }, data: { sha256: '0'.repeat(64) } });
    try {
      const res = await t.http().get(`/api/v1/attachments/${attachment.id}/download`).set('Cookie', owner.cookie).expect(500);
      expect(JSON.stringify(res.body)).not.toContain('%PDF');
    } finally {
      await t.prisma.fileObject.update({ where: { id: attachment.fileId }, data: { sha256: sha(PDF) } });
    }
  });
});

describe('households never see each other’s attachments (negative tests)', () => {
  let ownAttachmentId: string;
  beforeAll(async () => {
    ownAttachmentId = (await t.prisma.attachment.findFirstOrThrow({ where: { contractId } })).id;
  });

  it('another household cannot download the attachment', async () => {
    await t.http().get(`/api/v1/attachments/${ownAttachmentId}/download`).set('Cookie', other.cookie).expect(404);
  });

  it('another household cannot list the attachments of the contract', async () => {
    const res = await t.http().get(`/api/v1/attachments?contractId=${contractId}`).set('Cookie', other.cookie).expect(404);
    expect(JSON.stringify(res.body)).not.toContain('fatura-ficticia');
  });

  it('another household cannot attach a file to the contract or the bill', async () => {
    await upload(other, `/finance/contracts/${contractId}/attachments`, PDF, 'application/pdf').expect(404);
    await upload(other, `/finance/bills/${billId}/attachments`, PDF, 'application/pdf').expect(404);
    expect(await t.prisma.attachment.count({ where: { contractId } })).toBe(1);
  });

  it('asks for exactly one owner in the listing: a contract or a bill, not both', async () => {
    await t.http().get(`/api/v1/attachments?contractId=${contractId}&billId=${billId}`).set('Cookie', owner.cookie).expect(400);
    await t.http().get('/api/v1/attachments').set('Cookie', owner.cookie).expect(400);
  });
});
