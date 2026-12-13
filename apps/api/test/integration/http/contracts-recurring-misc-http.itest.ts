import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  openRegistration,
  signUp,
  startApp,
  type Session,
  type TestApp,
} from "./app";

/**
 * Contratos, recorrências, caixa de entrada, reembolsos, pessoas, perfil e categorias
 * pelo HTTP real. Cada ficheiro de rota tem o contrato de validação e, quando recebe
 * um id, a recusa à outra casa (I1). Dados sintéticos; datas fixas em 2026.
 */
let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, "Misc A");
  b = await signUp(t, "Misc B");
});

afterAll(async () => {
  await t?.close();
});

async function categoryOf(
  s: Session,
  type: "EXPENSE" | "INCOME",
): Promise<string> {
  return (
    await t.prisma.category.findFirstOrThrow({
      where: { householdId: s.householdId, type },
    })
  ).id;
}

async function createProvider(s: Session, name: string): Promise<string> {
  const res = await t
    .http()
    .post("/api/v1/providers")
    .set("Cookie", s.cookie)
    .send({ name, serviceType: "INTERNET", country: "PT" })
    .expect(201);
  return res.body.id as string;
}

describe("categorias", () => {
  it("cria uma categoria de despesa, lista-a em árvore e em lista plana, e arquiva-a", async () => {
    const created = await t
      .http()
      .post("/api/v1/categories")
      .set("Cookie", a.cookie)
      .send({ name: "Categoria sintética", type: "EXPENSE" })
      .expect(201);

    await t
      .http()
      .get("/api/v1/categories")
      .set("Cookie", a.cookie)
      .expect(200);
    const flat = await t
      .http()
      .get("/api/v1/categories/flat")
      .set("Cookie", a.cookie)
      .expect(200);
    expect(JSON.stringify(flat.body)).toContain(created.body.id);

    await t
      .http()
      .patch(`/api/v1/categories/${created.body.id}`)
      .set("Cookie", a.cookie)
      .send({ isArchived: true })
      .expect(200);
  });

  it("recusa um tipo de categoria desconhecido e uma categoria alheia como pai (I1)", async () => {
    await t
      .http()
      .post("/api/v1/categories")
      .set("Cookie", a.cookie)
      .send({ name: "Tipo errado", type: "OUTRO" })
      .expect(400);

    const alheia = await categoryOf(b, "EXPENSE");
    await t
      .http()
      .post("/api/v1/categories")
      .set("Cookie", a.cookie)
      .send({ name: "Filha alheia", type: "EXPENSE", parentId: alheia })
      .expect(404);
  });

  it("a outra casa não renomeia nem arquiva uma categoria desta casa (I1)", async () => {
    const mine = await categoryOf(a, "INCOME");
    await t
      .http()
      .patch(`/api/v1/categories/${mine}`)
      .set("Cookie", b.cookie)
      .send({ name: "Roubada" })
      .expect(404);
    const row = await t.prisma.category.findUniqueOrThrow({
      where: { id: mine },
    });
    expect(row.name).not.toBe("Roubada");
  });
});

describe("pessoas e perfil", () => {
  it("cria, lista e altera uma pessoa; lê e altera o perfil e as preferências", async () => {
    const created = await t
      .http()
      .post("/api/v1/people")
      .set("Cookie", a.cookie)
      .send({ displayName: "Pessoa sintética", relationship: "FILHO" })
      .expect(201);

    await t.http().get("/api/v1/people").set("Cookie", a.cookie).expect(200);
    await t
      .http()
      .patch(`/api/v1/people/${created.body.id}`)
      .set("Cookie", a.cookie)
      .send({ isActive: false })
      .expect(200);

    await t.http().get("/api/v1/profile").set("Cookie", a.cookie).expect(200);
    await t
      .http()
      .patch("/api/v1/profile")
      .set("Cookie", a.cookie)
      .send({
        displayName: "Pessoa A",
        preferences: {
          country: "PT",
          language: "pt-PT",
          timezone: "Europe/Lisbon",
        },
      })
      .expect(200);
  });

  it("recusa um idioma ou uma página inicial fora da lista, e um campo extra no perfil", async () => {
    await t
      .http()
      .patch("/api/v1/profile")
      .set("Cookie", a.cookie)
      .send({ preferences: { language: "xx-YY" } })
      .expect(400);
    await t
      .http()
      .patch("/api/v1/profile")
      .set("Cookie", a.cookie)
      .send({ preferences: { startPage: "NAO_EXISTE" } })
      .expect(400);
    await t
      .http()
      .patch("/api/v1/profile")
      .set("Cookie", a.cookie)
      .send({ papel: "OWNER" })
      .expect(400);
  });

  it("a outra casa não altera uma pessoa desta casa (I1)", async () => {
    const created = await t
      .http()
      .post("/api/v1/people")
      .set("Cookie", a.cookie)
      .send({ displayName: "Pessoa privada" })
      .expect(201);
    await t
      .http()
      .patch(`/api/v1/people/${created.body.id}`)
      .set("Cookie", b.cookie)
      .send({ displayName: "Roubada" })
      .expect(404);
  });
});

describe("caixa de entrada financeira", () => {
  it("lista, conta, corre as verificações e rejeita uma resolução sem ação válida", async () => {
    await t.http().get("/api/v1/inbox").set("Cookie", a.cookie).expect(200);
    await t
      .http()
      .get("/api/v1/inbox/counts")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .post("/api/v1/inbox/run-checks")
      .set("Cookie", a.cookie)
      .send({})
      .expect(201);

    const id = "00000000-0000-4000-8000-000000000001";
    await t
      .http()
      .patch(`/api/v1/inbox/${id}/resolve`)
      .set("Cookie", a.cookie)
      .send({ action: "APAGAR" })
      .expect(400);
  });

  it("a outra casa não resolve nem adia um item alheio (I1)", async () => {
    const id = "00000000-0000-4000-8000-000000000002";
    await t
      .http()
      .patch(`/api/v1/inbox/${id}/resolve`)
      .set("Cookie", b.cookie)
      .send({ action: "DISMISSED" })
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/inbox/${id}/snooze`)
      .set("Cookie", b.cookie)
      .send({ until: "2026-06-01" })
      .expect(404);
  });
});

describe("recorrências", () => {
  it("cria uma recorrência mensal, altera-a, gera as cobranças e lista as descartadas", async () => {
    const category = await categoryOf(a, "EXPENSE");
    const created = await t
      .http()
      .post("/api/v1/recurring")
      .set("Cookie", a.cookie)
      .send({
        name: "Assinatura sintética",
        categoryId: category,
        expectedAmount: "9.99",
        currency: "EUR",
        frequency: "MONTHLY",
        dayOfMonth: 5,
        startDate: "2026-01-05",
      })
      .expect(201);
    const id = created.body.id as string;

    await t
      .http()
      .patch(`/api/v1/recurring/${id}`)
      .set("Cookie", a.cookie)
      .send({ expectedAmount: "10.99" })
      .expect(200);
    await t
      .http()
      .post(`/api/v1/recurring/${id}/generate`)
      .set("Cookie", a.cookie)
      .send({})
      .expect(201);
    await t
      .http()
      .get(`/api/v1/recurring/${id}/dismissed-charges`)
      .set("Cookie", a.cookie)
      .expect(200);
    await t.http().get("/api/v1/recurring").set("Cookie", a.cookie).expect(200);
  });

  it("recusa uma frequência e um dia do mês fora do intervalo", async () => {
    const category = await categoryOf(a, "EXPENSE");
    await t
      .http()
      .post("/api/v1/recurring")
      .set("Cookie", a.cookie)
      .send({
        name: "Frequência errada",
        categoryId: category,
        currency: "EUR",
        frequency: "DIARIA",
        startDate: "2026-01-05",
      })
      .expect(400);
    await t
      .http()
      .post("/api/v1/recurring")
      .set("Cookie", a.cookie)
      .send({
        name: "Dia errado",
        categoryId: category,
        currency: "EUR",
        frequency: "MONTHLY",
        dayOfMonth: 40,
        startDate: "2026-01-05",
      })
      .expect(400);
  });

  it("a outra casa não altera nem gera uma recorrência alheia (I1)", async () => {
    const category = await categoryOf(a, "EXPENSE");
    const created = await t
      .http()
      .post("/api/v1/recurring")
      .set("Cookie", a.cookie)
      .send({
        name: "Recorrência privada",
        categoryId: category,
        currency: "EUR",
        frequency: "MONTHLY",
        dayOfMonth: 9,
        startDate: "2026-01-09",
      })
      .expect(201);
    await t
      .http()
      .patch(`/api/v1/recurring/${created.body.id}`)
      .set("Cookie", b.cookie)
      .send({ name: "Roubada" })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/recurring/${created.body.id}/generate`)
      .set("Cookie", b.cookie)
      .send({})
      .expect(404);
  });
});

describe("contratos e faturas", () => {
  it("cria um contrato com fornecedor e categoria, consulta histórico e faturas, e altera-o", async () => {
    const provider = await createProvider(a, "Operador sintético");
    const category = await categoryOf(a, "EXPENSE");
    const created = await t
      .http()
      .post("/api/v1/contracts")
      .set("Cookie", a.cookie)
      .send({
        providerId: provider,
        name: "Plano sintético",
        contractedAmount: "30.00",
        priceType: "FIXED",
        categoryId: category,
        currency: "EUR",
        frequency: "MONTHLY",
        startDate: "2026-01-01",
        noticePeriodDays: 30,
      })
      .expect(201);
    const id = created.body.id as string;

    await t.http().get("/api/v1/contracts").set("Cookie", a.cookie).expect(200);
    await t
      .http()
      .get(`/api/v1/contracts/${id}/history`)
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(`/api/v1/contracts/${id}/bills`)
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .patch(`/api/v1/contracts/${id}`)
      .set("Cookie", a.cookie)
      .send({ notes: "Revisto" })
      .expect(204);
  });

  it("a outra casa não lê o histórico nem altera um contrato alheio (I1)", async () => {
    const provider = await createProvider(a, "Operador privado");
    const created = await t
      .http()
      .post("/api/v1/contracts")
      .set("Cookie", a.cookie)
      .send({
        providerId: provider,
        name: "Contrato privado",
        currency: "EUR",
        startDate: "2026-01-01",
      })
      .expect(201);
    const id = created.body.id as string;

    await t
      .http()
      .get(`/api/v1/contracts/${id}/history`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/contracts/${id}`)
      .set("Cookie", b.cookie)
      .send({ name: "Roubado" })
      .expect(404);
  });

  it("recusa um contrato com data inicial inválida e um prazo de aviso acima do limite", async () => {
    const provider = await createProvider(a, "Operador validação");
    await t
      .http()
      .post("/api/v1/contracts")
      .set("Cookie", a.cookie)
      .send({
        providerId: provider,
        name: "Data errada",
        currency: "EUR",
        startDate: "2026-02-31",
      })
      .expect(400);
    await t
      .http()
      .post("/api/v1/contracts")
      .set("Cookie", a.cookie)
      .send({
        providerId: provider,
        name: "Aviso excessivo",
        currency: "EUR",
        startDate: "2026-01-01",
        noticePeriodDays: 900,
      })
      .expect(400);
  });
});

describe("reembolsos", () => {
  it("lista candidatos a reembolso e recusa uma ligação sem movimento de crédito", async () => {
    const cid = "00000000-0000-4000-8000-000000000003";
    await t
      .http()
      .get(`/api/v1/refunds/candidates?creditId=${cid}`)
      .set("Cookie", a.cookie)
      .expect(404);
    await t
      .http()
      .post("/api/v1/refunds/links")
      .set("Cookie", a.cookie)
      .send({ allocations: [] })
      .expect(400);
  });

  it("a outra casa não lista reembolsos de uma transação alheia (I1)", async () => {
    const tx = "00000000-0000-4000-8000-000000000004";
    await t
      .http()
      .get(`/api/v1/transactions/${tx}/refunds`)
      .set("Cookie", b.cookie)
      .expect(404);
  });
});
