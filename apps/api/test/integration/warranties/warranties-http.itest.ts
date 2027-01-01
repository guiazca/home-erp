/**
 * Warranty products and their invoices over HTTP, against PostgreSQL. Synthetic data only.
 * The storage lives in a temporary directory, so nothing is written under data/.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openRegistration, signUp, startApp, type Session, type TestApp } from '../http/app';

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const PDF = Buffer.from('%PDF-1.4\n% fatura ficticia de teste\n%%EOF\n');

let t: TestApp;
let storageDir: string;
let owner: Session;
let other: Session;
let productId: string;

beforeAll(async () => {
  storageDir = mkdtempSync(join(tmpdir(), 'home-erp-warranty-'));
  process.env.STORAGE_DIR = storageDir;
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Garantias Dono');
  other = await signUp(t, 'Garantias Outra');
  const created = await t
    .http()
    .post('/api/v1/finance/warranties/products')
    .set('Cookie', owner.cookie)
    .send({ name: 'Portátil ficticio', warranties: [{ kind: 'LEGAL', startDate: '2026-01-01', endDate: '2028-01-01' }] })
    .expect(201);
  productId = created.body.id as string;
});

afterAll(async () => {
  await t.close();
  rmSync(storageDir, { recursive: true, force: true });
});

const upload = (session: Session, id: string, body: Buffer, type: string, name = 'fatura-ficticia.pdf') =>
  t
    .http()
    .post(`/api/v1/finance/warranties/products/${id}/invoice`)
    .set('Cookie', session.cookie)
    .set('Content-Type', type)
    .set('X-File-Name', encodeURIComponent(name))
    .send(body);

describe('warranty invoices (HTTP, PostgreSQL)', () => {
  it('stores the invoice with the product and gives it back unchanged', async () => {
    const res = await upload(owner, productId, PDF, 'application/pdf').expect(201);
    expect(res.body).toMatchObject({ id: productId, hasInvoice: true });

    const down = await t.http().get(`/api/v1/finance/warranties/products/${productId}/invoice`).set('Cookie', owner.cookie).expect(200);
    expect(down.headers['content-type']).toBe('application/pdf');
    expect(down.headers['x-content-type-options']).toBe('nosniff');
    expect(sha(Buffer.from(down.body as Buffer))).toBe(sha(PDF));
  });

  it('gives another household neither the product nor its invoice, and stores nothing there', async () => {
    await upload(other, productId, PDF, 'application/pdf').expect(404);
    await t.http().get(`/api/v1/finance/warranties/products/${productId}/invoice`).set('Cookie', other.cookie).expect(404);
    const list = await t.http().get('/api/v1/finance/warranties').set('Cookie', other.cookie).expect(200);
    expect(list.body.products).toEqual([]);
  });

  it('refuses a file whose content does not match its declared type', async () => {
    await upload(owner, productId, PDF, 'image/png').expect(400);
  });

  it('says there is no invoice when none was stored for a product', async () => {
    const created = await t
      .http()
      .post('/api/v1/finance/warranties/products')
      .set('Cookie', owner.cookie)
      .send({ name: 'Sem nota' })
      .expect(201);
    const res = await t
      .http()
      .get(`/api/v1/finance/warranties/products/${created.body.id}/invoice`)
      .set('Cookie', owner.cookie)
      .expect(404);
    expect(res.body.messageCode).toBe('WARRANTY_INVOICE_NOT_FOUND');
  });
});
