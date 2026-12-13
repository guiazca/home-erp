import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  openRegistration,
  signUp,
  startApp,
  type Session,
  type TestApp,
} from "./app";

/**
 * Investimentos (cadastro), acessos e convites, relatórios e instância, pelo HTTP real.
 * Papéis e convites são decididos no servidor (I2); cada id é recusado a outra casa
 * (I1). Dados sintéticos; sem palavras-passe reais.
 */
let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, "Acc A");
  b = await signUp(t, "Acc B");
  // Gerir membros, convites e recuperações exige o administrador da instância (I2).
  await t.prisma.instanceSettings.upsert({
    where: { id: 1 },
    create: { id: 1, registrationOpen: true, adminUserId: a.userId },
    update: { adminUserId: a.userId },
  });
});

afterAll(async () => {
  await t?.close();
});

describe("investimentos (cadastro)", () => {
  it("cria carteira e ativo, altera-os, arquiva e reativa, e lista por estado", async () => {
    const portfolio = await t
      .http()
      .post("/api/v1/investments/portfolios")
      .set("Cookie", a.cookie)
      .send({ name: "Carteira sintética" })
      .expect(201);
    const pid = portfolio.body.id as string;

    await t
      .http()
      .get("/api/v1/investments/institutions")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get("/api/v1/investments/portfolios?status=ACTIVE")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(`/api/v1/investments/portfolios/${pid}`)
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .patch(`/api/v1/investments/portfolios/${pid}`)
      .set("Cookie", a.cookie)
      .send({ name: "Carteira v2" })
      .expect(200);

    const asset = await t
      .http()
      .post("/api/v1/investments/assets")
      .set("Cookie", a.cookie)
      .send({
        assetClass: "CDB",
        name: "CDB sintético",
        issuer: "Emissor sintético",
        maturityDate: "2030-01-10",
        indexer: "CDI",
      })
      .expect(201);
    const aid = asset.body.id as string;

    await t
      .http()
      .get("/api/v1/investments/assets?class=CDB&status=ACTIVE&q=sint")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(`/api/v1/investments/assets/${aid}`)
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .patch(`/api/v1/investments/assets/${aid}`)
      .set("Cookie", a.cookie)
      .send({ rateNote: "100% do CDI" })
      .expect(200);
    await t
      .http()
      .post(`/api/v1/investments/assets/${aid}/archive`)
      .set("Cookie", a.cookie)
      .expect(201);
    await t
      .http()
      .post(`/api/v1/investments/assets/${aid}/reactivate`)
      .set("Cookie", a.cookie)
      .expect(201);
    await t
      .http()
      .post(`/api/v1/investments/portfolios/${pid}/archive`)
      .set("Cookie", a.cookie)
      .expect(201);
    await t
      .http()
      .post(`/api/v1/investments/portfolios/${pid}/reactivate`)
      .set("Cookie", a.cookie)
      .expect(201);
  });

  it("recusa uma classe de ativo desconhecida", async () => {
    await t
      .http()
      .post("/api/v1/investments/assets")
      .set("Cookie", a.cookie)
      .send({ assetClass: "BITCOIN", name: "Inválido" })
      .expect(400);
  });

  it("a outra casa não lê, altera nem arquiva carteiras e ativos desta casa (I1)", async () => {
    const portfolio = await t
      .http()
      .post("/api/v1/investments/portfolios")
      .set("Cookie", a.cookie)
      .send({ name: "Carteira privada" })
      .expect(201);
    const asset = await t
      .http()
      .post("/api/v1/investments/assets")
      .set("Cookie", a.cookie)
      .send({ assetClass: "ETF", code: "ETFSINT", name: "ETF privado" })
      .expect(201);

    await t
      .http()
      .get(`/api/v1/investments/portfolios/${portfolio.body.id}`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/investments/portfolios/${portfolio.body.id}`)
      .set("Cookie", b.cookie)
      .send({ name: "x" })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/investments/portfolios/${portfolio.body.id}/archive`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .get(`/api/v1/investments/assets/${asset.body.id}`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/investments/assets/${asset.body.id}`)
      .set("Cookie", b.cookie)
      .send({ name: "x" })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/investments/assets/${asset.body.id}/archive`)
      .set("Cookie", b.cookie)
      .expect(404);
  });
});

describe("membros, acessos e convites", () => {
  it("lista os membros e recusa alterar um membro de outra casa (I1)", async () => {
    const list = await t
      .http()
      .get("/api/v1/members")
      .set("Cookie", a.cookie)
      .expect(200);
    const own = await t.prisma.householdMembership.findFirstOrThrow({
      where: { userId: a.userId },
    });
    expect(JSON.stringify(list.body)).toContain(own.id);

    const bMembership = await t.prisma.householdMembership.findFirstOrThrow({
      where: { userId: b.userId },
    });
    await t
      .http()
      .patch(`/api/v1/members/${bMembership.id}`)
      .set("Cookie", a.cookie)
      .send({ role: "VIEWER" })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/members/${bMembership.id}/revoke`)
      .set("Cookie", a.cookie)
      .send({})
      .expect(404);
    await t
      .http()
      .post(`/api/v1/members/${bMembership.id}/password-reset`)
      .set("Cookie", a.cookie)
      .send({})
      .expect(404);

    const unchanged = await t.prisma.householdMembership.findUniqueOrThrow({
      where: { id: bMembership.id },
    });
    expect(unchanged.role).toBe("OWNER");
    expect(unchanged.revokedAt).toBeNull();
  });

  it("recusa um papel fora da lista de papéis atribuíveis", async () => {
    const own = await t.prisma.householdMembership.findFirstOrThrow({
      where: { userId: a.userId },
    });
    await t
      .http()
      .patch(`/api/v1/members/${own.id}`)
      .set("Cookie", a.cookie)
      .send({ role: "OWNER" })
      .expect(400);
  });

  it("um convite cria-se, pré-visualiza-se e revoga-se; um token inválido não revela nada", async () => {
    const invite = await t
      .http()
      .post("/api/v1/invites")
      .set("Cookie", a.cookie)
      .send({
        email: "convidado.sintetico@example.test",
        expiresInDays: 3,
        role: "VIEWER",
      })
      .expect(201);

    await t.http().get("/api/v1/invites").set("Cookie", a.cookie).expect(200);
    await t
      .http()
      .post(`/api/v1/invites/${invite.body.id}/revoke`)
      .set("Cookie", a.cookie)
      .send({})
      .expect(200);

    await t
      .http()
      .post("/api/v1/auth/invites/preview")
      .send({ token: "token-invalido-com-vinte-caracteres" })
      .expect(404);
  });

  it("a outra casa não revoga um convite desta casa (I1)", async () => {
    const invite = await t
      .http()
      .post("/api/v1/invites")
      .set("Cookie", a.cookie)
      .send({ email: "outro.convidado@example.test", expiresInDays: 2 })
      .expect(201);
    // Gerir convites é só do administrador da instância: a outra casa é recusada antes de
    // se ver o convite (403, e não 404).
    await t
      .http()
      .post(`/api/v1/invites/${invite.body.id}/revoke`)
      .set("Cookie", b.cookie)
      .send({})
      .expect(403);
  });

  it("a mudança de palavra-passe recusa a atual errada e a nova curta", async () => {
    await t
      .http()
      .post("/api/v1/auth/password")
      .set("Cookie", a.cookie)
      .send({
        currentPassword: "errada-sintetica-000",
        newPassword: "nova-sintetica-123456",
      })
      .expect(403);
    await t
      .http()
      .post("/api/v1/auth/password")
      .set("Cookie", a.cookie)
      .send({ currentPassword: "senha-sintetica-123", newPassword: "curta" })
      .expect(400);
  });
});

describe("relatórios", () => {
  it("devolve o mensal, os saldos, o anual e as exportações (CSV simples e contabilística, JSON)", async () => {
    await t
      .http()
      .get("/api/v1/reports/monthly?month=2026-03-01")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get("/api/v1/reports/balances")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get("/api/v1/reports/annual?year=2026")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(
        "/api/v1/reports/export/transactions?from=2026-01-01&to=2026-12-31&mode=simple",
      )
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(
        "/api/v1/reports/export/transactions?from=2026-01-01&to=2026-12-31&mode=ledger",
      )
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(
        "/api/v1/reports/export/transactions.json?from=2026-01-01&to=2026-12-31",
      )
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get("/api/v1/reports/export/annual?year=2026")
      .set("Cookie", a.cookie)
      .expect(200);
  });

  it("recusa um mês civil inválido e um ano fora do intervalo", async () => {
    await t
      .http()
      .get("/api/v1/reports/monthly?month=2026-13")
      .set("Cookie", a.cookie)
      .expect(400);
    await t
      .http()
      .get("/api/v1/reports/annual?year=1999")
      .set("Cookie", a.cookie)
      .expect(400);
  });
});

describe("instância", () => {
  it("a rota pública indica se o registo está aberto, sem sessão", async () => {
    const res = await t.http().get("/api/v1/instance/public").expect(200);
    expect(typeof res.body.registrationOpen).toBe("boolean");
  });

  it("o estado da instância e a abertura do registo respondem à sessão", async () => {
    await t.http().get("/api/v1/instance").set("Cookie", a.cookie).expect(200);
    await t
      .http()
      .patch("/api/v1/instance/registration")
      .set("Cookie", a.cookie)
      .send({ open: true })
      .expect(200);
    await t
      .http()
      .patch("/api/v1/instance/registration")
      .set("Cookie", a.cookie)
      .send({ open: "sim" })
      .expect(400);
  });
});
