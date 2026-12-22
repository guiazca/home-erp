import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openRegistration, signUp, startApp, type Session, type TestApp } from "./app";
import { issueApiToken } from "../../../src/cli/api-token";

/**
 * Rotas HTTP da caixa de documentos (controller): entradas inválidas que o controller
 * recusa antes do serviço, e a credencial de submissão (ADR-0037/0038): só submete QR,
 * nunca lê a pilha nem aprova. Dados sintéticos; QR inventado.
 */
// Synthetic QR: every value is invented.
const RAW =
  "A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT SINT/1*H:ATSINT-1*I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:abcd*R:1234";
const RANDOM = "00000000-0000-4000-8000-0000000000aa";

let t: TestApp;
let a: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, "Inbox HTTP A");
});

afterAll(async () => {
  await t?.close();
});

describe("caixa de documentos: entradas do controller", () => {
  it("ignores an invalid cursor and a non-positive limit, answering the first page", async () => {
    const res = await t
      .http()
      .get("/api/v1/documents/inbox?cursor=nao-e-uuid&limit=0")
      .set("Cookie", a.cookie);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it("accepts a valid limit", async () => {
    const res = await t
      .http()
      .get("/api/v1/documents/inbox?limit=5")
      .set("Cookie", a.cookie);
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
  });

  it("answers not found for an approve or reject id that is not a UUID", async () => {
    const approve = await t
      .http()
      .post("/api/v1/documents/inbox/nao-e-uuid/approve")
      .set("Cookie", a.cookie)
      .send({ categoryId: RANDOM, currency: "EUR", accountId: RANDOM });
    expect(approve.status).toBe(404);
    expect(approve.body).toMatchObject({ messageCode: "DOCUMENT_NOT_FOUND_OR_REVIEWED" });

    const reject = await t
      .http()
      .post("/api/v1/documents/inbox/nao-e-uuid/reject")
      .set("Cookie", a.cookie);
    expect(reject.status).toBe(404);
  });

  it("refuses an approval that names both an account and a card, or neither", async () => {
    const both = await t
      .http()
      .post(`/api/v1/documents/inbox/${RANDOM}/approve`)
      .set("Cookie", a.cookie)
      .send({ categoryId: RANDOM, currency: "EUR", accountId: RANDOM, cardId: RANDOM });
    expect(both.status).toBe(400);
    expect(both.body).toMatchObject({ messageCode: "DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE" });

    const neither = await t
      .http()
      .post(`/api/v1/documents/inbox/${RANDOM}/approve`)
      .set("Cookie", a.cookie)
      .send({ categoryId: RANDOM, currency: "EUR" });
    expect(neither.status).toBe(400);
    expect(neither.body).toMatchObject({ messageCode: "DOCUMENT_ACCOUNT_AND_CARD_EXCLUSIVE" });
  });

  it("lets a submission credential send a QR, recorded as an AI submission", async () => {
    const token = await issueApiToken(t.prisma, a.email, 7, { inbox: true });
    const res = await t
      .http()
      .post("/api/v1/documents/inbox/qr")
      .set("Authorization", `Bearer ${token}`)
      .send({ raw: RAW });
    expect(res.status).toBeLessThan(300);

    const audit = await t.prisma.auditEvent.findFirst({
      where: { householdId: a.householdId, action: "document_inbox.submitted" },
      orderBy: { id: "desc" },
    });
    expect(audit?.actorType).toBe("AI");
  });

  it("refuses a submission credential that was not issued with the inbox flag", async () => {
    const token = await issueApiToken(t.prisma, a.email, 7);
    const res = await t
      .http()
      .post("/api/v1/documents/inbox/qr")
      .set("Authorization", `Bearer ${token}`)
      .send({ raw: RAW });
    expect(res.status).toBe(403);
  });

  it("keeps a read-only credential away from the pending pile and from approvals", async () => {
    const token = await issueApiToken(t.prisma, a.email, 7, { inbox: true });
    const list = await t
      .http()
      .get("/api/v1/documents/inbox")
      .set("Authorization", `Bearer ${token}`);
    expect(list.status).toBeGreaterThanOrEqual(400);

    const approve = await t
      .http()
      .post(`/api/v1/documents/inbox/${RANDOM}/approve`)
      .set("Authorization", `Bearer ${token}`)
      .send({ categoryId: RANDOM, currency: "EUR", accountId: RANDOM });
    expect(approve.status).toBeGreaterThanOrEqual(400);
  });
});
