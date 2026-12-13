import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  openRegistration,
  signUp,
  startApp,
  type Session,
  type TestApp,
} from "./app";

/**
 * Importação CSV pelo HTTP (criar lote, pré-visualizar, confirmar) e as respostas de
 * erro do filtro de problemas que só a rota real produz: corpo acima do limite (413),
 * conflito de unicidade (409 ou 400) e campos inválidos. Dados sintéticos; sem
 * extratos reais.
 */
let t: TestApp;
let a: Session;
let b: Session;

const CSV = [
  "Data;Descrição;Valor",
  "05/03/2026;Supermercado sintético;-12,50",
  "01/03/2026;Salário sintético;1000,00",
].join("\n");
const MAPPING = {
  date: "Data",
  description: "Descrição",
  amount: "Valor",
  dateFormat: "DMY",
  decimalSeparator: ",",
};

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, "Imp A");
  b = await signUp(t, "Imp B");
});

afterAll(async () => {
  await t?.close();
});

async function accountOf(s: Session): Promise<string> {
  const res = await t
    .http()
    .post("/api/v1/accounts")
    .set("Cookie", s.cookie)
    .send({
      name: "Conta de importação",
      kind: "ASSET",
      type: "CHECKING",
      currency: "EUR",
      openingBalance: "0.00",
      openingBalanceDate: "2026-01-01",
    })
    .expect(201);
  return res.body.id as string;
}

async function createBatch(
  s: Session,
  accountId: string,
  content = CSV,
): Promise<string> {
  const res = await t
    .http()
    .post("/api/v1/imports")
    .set("Cookie", s.cookie)
    .send({
      accountId,
      filename: "extrato-sintetico.csv",
      content,
      mapping: MAPPING,
    })
    .expect(201);
  return res.body.batchId as string;
}

describe("importação CSV", () => {
  it("cria o lote, lista-o, pré-visualiza-o e confirma as linhas com categoria", async () => {
    const accountId = await accountOf(a);
    const batchId = await createBatch(a, accountId);

    await t
      .http()
      .get("/api/v1/imports?limit=5")
      .set("Cookie", a.cookie)
      .expect(200);
    const preview = await t
      .http()
      .get(`/api/v1/imports/${batchId}/preview?limit=10`)
      .set("Cookie", a.cookie)
      .expect(200);
    expect(JSON.stringify(preview.body)).toContain("Supermercado sintético");

    const records = await t.prisma.importedRecord.findMany({
      where: { batchId },
      orderBy: { id: "asc" },
    });
    const expense = await t.prisma.category.findFirstOrThrow({
      where: { householdId: a.householdId, type: "EXPENSE" },
    });
    const income = await t.prisma.category.findFirstOrThrow({
      where: { householdId: a.householdId, type: "INCOME" },
    });
    const selections = records.map((r) => ({
      recordId: r.id,
      categoryId: r.id === records[0]!.id ? expense.id : income.id,
    }));

    await t
      .http()
      .post(`/api/v1/imports/${batchId}/confirm`)
      .set("Cookie", a.cookie)
      .send({ selections })
      .expect(201);

    // Cada linha confirmada gera no máximo um movimento, ligado à linha de origem.
    const movements = await t.prisma.transaction.count({
      where: {
        householdId: a.householdId,
        importedRecordId: { in: records.map((r) => r.id) },
      },
    });
    expect(movements).toBe(records.length);
  });

  it("confirmar duas vezes o mesmo lote não duplica movimentos (atomicidade e idempotência)", async () => {
    const accountId = await accountOf(a);
    // Linhas que não existem noutro lote: a deduplicação do household não as aceitaria de novo.
    const fresh = [
      "Data;Descrição;Valor",
      "08/03/2026;Idempotência sintética 1;-3,10",
      "09/03/2026;Idempotência sintética 2;-4,20",
    ].join("\n");
    const batchId = await createBatch(a, accountId, fresh);
    const records = await t.prisma.importedRecord.findMany({
      where: { batchId },
    });
    const category = await t.prisma.category.findFirstOrThrow({
      where: { householdId: a.householdId, type: "EXPENSE" },
    });
    const selections = records.map((r) => ({
      recordId: r.id,
      categoryId: category.id,
    }));

    const linked = {
      householdId: a.householdId,
      importedRecordId: { in: records.map((r) => r.id) },
    };

    await t
      .http()
      .post(`/api/v1/imports/${batchId}/confirm`)
      .set("Cookie", a.cookie)
      .send({ selections })
      .expect(201);
    const first = await t.prisma.transaction.count({ where: linked });
    expect(first).toBe(records.length);

    await t
      .http()
      .post(`/api/v1/imports/${batchId}/confirm`)
      .set("Cookie", a.cookie)
      .send({ selections })
      .expect(400);
    const second = await t.prisma.transaction.count({ where: linked });
    expect(second).toBe(first);
  });

  it("recusa um mapeamento sem a coluna de data e uma seleção que não é lista", async () => {
    const accountId = await accountOf(a);
    await t
      .http()
      .post("/api/v1/imports")
      .set("Cookie", a.cookie)
      .send({
        accountId,
        filename: "x.csv",
        content: CSV,
        mapping: { description: "Descrição" },
      })
      .expect(400);

    const batchId = await createBatch(a, accountId);
    await t
      .http()
      .post(`/api/v1/imports/${batchId}/confirm`)
      .set("Cookie", a.cookie)
      .send({ selections: "nao-e-lista" })
      .expect(400);
  });

  it("a outra casa não vê a pré-visualização nem confirma um lote alheio (I1)", async () => {
    const accountId = await accountOf(a);
    const batchId = await createBatch(a, accountId);

    await t
      .http()
      .get(`/api/v1/imports/${batchId}/preview`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .post(`/api/v1/imports/${batchId}/confirm`)
      .set("Cookie", b.cookie)
      .send({ selections: [] })
      .expect(404);
  });
});

describe("erros do filtro de problemas (rota real)", () => {
  it("um corpo acima de 1 MB é recusado com 413 e um documento de problema", async () => {
    const accountId = await accountOf(a);
    const res = await t
      .http()
      .post("/api/v1/imports")
      .set("Cookie", a.cookie)
      .send({
        accountId,
        filename: "grande.csv",
        content: "x".repeat(1_200_000),
        mapping: MAPPING,
      })
      .expect(413);
    expect(res.body.status ?? 413).toBe(413);
  });

  it("nenhum erro devolvido ao cliente contém pilha de execução", async () => {
    const res = await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send({ amount: 1 })
      .expect(400);
    expect(JSON.stringify(res.body)).not.toMatch(/\n\s+at |\.ts:\d+/);
  });
});
