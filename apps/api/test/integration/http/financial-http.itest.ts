import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  openRegistration,
  signUp,
  startApp,
  type Session,
  type TestApp,
} from "./app";

/**
 * Rotas financeiras pelo HTTP real: contas, movimentos, cartões e orçamentos.
 * Os serviços já têm testes de integração; aqui verifica-se o contrato que só a
 * rota dá: validação de montantes em string decimal, códigos de estado e, sobretudo,
 * que outra casa não consegue ler nem alterar um id desta (invariante I1).
 * Dados sintéticos; datas fixas em 2026.
 */
let t: TestApp;
let a: Session;
let b: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  a = await signUp(t, "Fin A");
  b = await signUp(t, "Fin B");
});

afterAll(async () => {
  await t?.close();
});

async function categoryOf(
  s: Session,
  type: "EXPENSE" | "INCOME",
): Promise<string> {
  const row = await t.prisma.category.findFirstOrThrow({
    where: { householdId: s.householdId, type },
  });
  return row.id;
}

async function createAccount(s: Session, name: string): Promise<string> {
  const res = await t
    .http()
    .post("/api/v1/accounts")
    .set("Cookie", s.cookie)
    .send({
      name,
      kind: "ASSET",
      type: "CHECKING",
      currency: "EUR",
      openingBalance: "500.00",
      openingBalanceDate: "2026-01-01",
    })
    .expect(201);
  return res.body.id as string;
}

describe("contas", () => {
  it("cria, lista, lê e devolve os totais da própria casa", async () => {
    const id = await createAccount(a, "Conta à ordem sintética");

    const list = await t
      .http()
      .get("/api/v1/accounts")
      .set("Cookie", a.cookie)
      .expect(200);
    expect(JSON.stringify(list.body)).toContain(id);

    await t
      .http()
      .get("/api/v1/accounts/totals")
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(`/api/v1/accounts/${id}`)
      .set("Cookie", a.cookie)
      .expect(200);
  });

  it("recusa um saldo inicial que não é string decimal (sem number, ADR-0013)", async () => {
    await t
      .http()
      .post("/api/v1/accounts")
      .set("Cookie", a.cookie)
      .send({
        name: "Saldo numérico",
        kind: "ASSET",
        type: "CHECKING",
        currency: "EUR",
        openingBalance: 500,
      })
      .expect(400);
  });

  it("recusa um id que não é UUID, com 400 antes de chegar ao serviço", async () => {
    await t
      .http()
      .get("/api/v1/accounts/nao-e-uuid")
      .set("Cookie", a.cookie)
      .expect(400);
  });

  it("a outra casa não lê, não altera nem arquiva a conta (I1)", async () => {
    const id = await createAccount(a, "Conta privada da casa A");

    await t
      .http()
      .get(`/api/v1/accounts/${id}`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/accounts/${id}`)
      .set("Cookie", b.cookie)
      .send({ name: "Roubada" })
      .expect(404);
    await t
      .http()
      .post(`/api/v1/accounts/${id}/archive`)
      .set("Cookie", b.cookie)
      .expect(404);

    const stillA = await t.prisma.financialAccount.findUniqueOrThrow({
      where: { id },
    });
    expect(stillA.name).toBe("Conta privada da casa A");
    expect(stillA.status).toBe("ACTIVE");
  });

  it("arquiva e reativa a própria conta", async () => {
    const id = await createAccount(a, "Conta a arquivar");
    await t
      .http()
      .post(`/api/v1/accounts/${id}/archive`)
      .set("Cookie", a.cookie)
      .expect(201);
    await t
      .http()
      .post(`/api/v1/accounts/${id}/reactivate`)
      .set("Cookie", a.cookie)
      .expect(201);
  });
});

describe("movimentos", () => {
  it("regista despesa, receita e transferência com montantes em string", async () => {
    const acc = await createAccount(a, "Conta movimentos");
    const other = await createAccount(a, "Conta destino");
    const expense = await categoryOf(a, "EXPENSE");
    const income = await categoryOf(a, "INCOME");

    await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send({
        accountId: acc,
        categoryId: expense,
        amount: "12.50",
        currency: "EUR",
        date: "2026-03-05",
        description: "Mercado sintético",
      })
      .expect(201);

    await t
      .http()
      .post("/api/v1/transactions/income")
      .set("Cookie", a.cookie)
      .send({
        accountId: acc,
        categoryId: income,
        amount: "1000.00",
        currency: "EUR",
        date: "2026-03-01",
        description: "Salário sintético",
      })
      .expect(201);

    await t
      .http()
      .post("/api/v1/transactions/transfer")
      .set("Cookie", a.cookie)
      .send({
        fromAccountId: acc,
        toAccountId: other,
        amount: "100.00",
        currency: "EUR",
        date: "2026-03-02",
        description: "Poupança sintética",
      })
      .expect(201);
  });

  it("recusa um montante com vírgula ou negativo", async () => {
    const acc = await createAccount(a, "Conta validação");
    const expense = await categoryOf(a, "EXPENSE");
    const body = (amount: string) => ({
      accountId: acc,
      categoryId: expense,
      amount,
      currency: "EUR",
      date: "2026-03-05",
      description: "x",
    });

    await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send(body("12,50"))
      .expect(400);
    await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send(body("-5.00"))
      .expect(400);
  });

  it("recusa uma data que não é um dia civil", async () => {
    const acc = await createAccount(a, "Conta data");
    const expense = await categoryOf(a, "EXPENSE");
    await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send({
        accountId: acc,
        categoryId: expense,
        amount: "1.00",
        currency: "EUR",
        date: "2026-02-30",
        description: "x",
      })
      .expect(400);
  });

  it("lista com paginação por cursor, com limite dentro do intervalo", async () => {
    await t
      .http()
      .get("/api/v1/transactions?limit=500")
      .set("Cookie", a.cookie)
      .expect(400);
    await t
      .http()
      .get("/api/v1/transactions?limit=2")
      .set("Cookie", a.cookie)
      .expect(200);
  });

  it("cancela um movimento da própria casa com motivo; sem motivo é recusado", async () => {
    const acc = await createAccount(a, "Conta cancelamento");
    const expense = await categoryOf(a, "EXPENSE");
    const created = await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send({
        accountId: acc,
        categoryId: expense,
        amount: "7.00",
        currency: "EUR",
        date: "2026-03-06",
        description: "Engano",
      })
      .expect(201);
    const txId = created.body.id as string;

    await t
      .http()
      .delete(`/api/v1/transactions/${txId}`)
      .set("Cookie", a.cookie)
      .send({})
      .expect(400);
    await t
      .http()
      .delete(`/api/v1/transactions/${txId}`)
      .set("Cookie", a.cookie)
      .send({ reason: "Lançado por engano" })
      .expect(200);
  });

  it("a outra casa não cancela nem recategoriza um movimento alheio (I1)", async () => {
    const acc = await createAccount(a, "Conta alheia");
    const expense = await categoryOf(a, "EXPENSE");
    const created = await t
      .http()
      .post("/api/v1/transactions/expense")
      .set("Cookie", a.cookie)
      .send({
        accountId: acc,
        categoryId: expense,
        amount: "9.00",
        currency: "EUR",
        date: "2026-03-07",
        description: "Privado",
      })
      .expect(201);
    const txId = created.body.id as string;
    const bCategory = await categoryOf(b, "EXPENSE");

    await t
      .http()
      .delete(`/api/v1/transactions/${txId}`)
      .set("Cookie", b.cookie)
      .send({ reason: "Tentativa alheia" })
      .expect(404);
    await t
      .http()
      .patch(`/api/v1/transactions/${txId}/category`)
      .set("Cookie", b.cookie)
      .send({ categoryId: bCategory })
      .expect(404);

    const row = await t.prisma.transaction.findUniqueOrThrow({
      where: { id: txId },
    });
    expect(row.status).not.toBe("CANCELLED");
  });

  it("pré-visualiza candidatos de pagamento de cartão com data e montante válidos", async () => {
    const acc = await createAccount(a, "Conta candidatos");
    await t
      .http()
      .get(
        `/api/v1/transactions/card-payment-candidates?fromAccountId=${acc}&amount=50.00&date=2026-03-10`,
      )
      .set("Cookie", a.cookie)
      .expect(200);
    await t
      .http()
      .get(
        `/api/v1/transactions/card-payment-candidates?fromAccountId=${acc}&amount=50,00&date=2026-03-10`,
      )
      .set("Cookie", a.cookie)
      .expect(400);
  });
});

describe("cartões de crédito", () => {
  it("cria um cartão, lista-o e devolve os extratos vazios de um cartão novo", async () => {
    const created = await t
      .http()
      .post("/api/v1/cards")
      .set("Cookie", a.cookie)
      .send({
        name: "Cartão sintético",
        currency: "EUR",
        closingDay: 10,
        dueDay: 20,
        lastFour: "1234",
      })
      .expect(201);
    const cardId = created.body.id as string;

    const list = await t
      .http()
      .get("/api/v1/cards")
      .set("Cookie", a.cookie)
      .expect(200);
    expect(JSON.stringify(list.body)).toContain(cardId);

    const statements = await t
      .http()
      .get(`/api/v1/cards/${cardId}/statements`)
      .set("Cookie", a.cookie)
      .expect(200);
    expect(statements.body).toEqual([]);
  });

  it("recusa um dia de fecho fora de 1 a 31", async () => {
    await t
      .http()
      .post("/api/v1/cards")
      .set("Cookie", a.cookie)
      .send({
        name: "Dia inválido",
        currency: "EUR",
        closingDay: 0,
        dueDay: 20,
      })
      .expect(400);
  });

  it("a outra casa não vê os extratos nem arquiva um cartão alheio (I1)", async () => {
    const created = await t
      .http()
      .post("/api/v1/cards")
      .set("Cookie", a.cookie)
      .send({
        name: "Cartão privado",
        currency: "EUR",
        closingDay: 5,
        dueDay: 15,
      })
      .expect(201);
    const cardId = created.body.id as string;

    await t
      .http()
      .get(`/api/v1/cards/${cardId}/statements`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .post(`/api/v1/cards/${cardId}/archive`)
      .set("Cookie", b.cookie)
      .expect(404);
    await t
      .http()
      .get(`/api/v1/cards/${cardId}/unassigned-movements`)
      .set("Cookie", b.cookie)
      .expect(404);
  });

  it("arquiva e reativa o próprio cartão", async () => {
    const created = await t
      .http()
      .post("/api/v1/cards")
      .set("Cookie", a.cookie)
      .send({
        name: "Cartão a arquivar",
        currency: "EUR",
        closingDay: 8,
        dueDay: 18,
      })
      .expect(201);
    await t
      .http()
      .post(`/api/v1/cards/${created.body.id}/archive`)
      .set("Cookie", a.cookie)
      .expect(201);
    await t
      .http()
      .post(`/api/v1/cards/${created.body.id}/reactivate`)
      .set("Cookie", a.cookie)
      .expect(201);
  });
});

describe("orçamentos", () => {
  it("define, consulta e remove um limite mensal por categoria e moeda", async () => {
    const category = await categoryOf(a, "EXPENSE");
    await t
      .http()
      .put("/api/v1/budgets/limits")
      .set("Cookie", a.cookie)
      .send({
        month: "2026-03-01",
        categoryId: category,
        currency: "EUR",
        plannedAmount: "300.00",
      })
      .expect(200);

    const status = await t
      .http()
      .get("/api/v1/budgets/status?month=2026-03-15")
      .set("Cookie", a.cookie)
      .expect(200);
    expect(JSON.stringify(status.body)).toContain(category);

    await t.http().get("/api/v1/budgets").set("Cookie", a.cookie).expect(200);

    await t
      .http()
      .delete(
        `/api/v1/budgets/limits?month=2026-03-01&categoryId=${category}&currency=EUR`,
      )
      .set("Cookie", a.cookie)
      .expect(200);
  });

  it("recusa um limite com vírgula decimal", async () => {
    const category = await categoryOf(a, "EXPENSE");
    await t
      .http()
      .put("/api/v1/budgets/limits")
      .set("Cookie", a.cookie)
      .send({
        month: "2026-03-01",
        categoryId: category,
        currency: "EUR",
        plannedAmount: "300,00",
      })
      .expect(400);
  });

  it("a outra casa não altera o limite desta casa (I1)", async () => {
    const category = await categoryOf(a, "EXPENSE");
    await t
      .http()
      .put("/api/v1/budgets/limits")
      .set("Cookie", a.cookie)
      .send({
        month: "2026-04-01",
        categoryId: category,
        currency: "EUR",
        plannedAmount: "150.00",
      })
      .expect(200);

    // A categoria é da casa A: a casa B não pode fixar limite nela.
    await t
      .http()
      .put("/api/v1/budgets/limits")
      .set("Cookie", b.cookie)
      .send({
        month: "2026-04-01",
        categoryId: category,
        currency: "EUR",
        plannedAmount: "999.00",
      })
      .expect(404);

    // A casa B não vê, no seu próprio mapa de orçamento, nada da categoria da casa A.
    const seenByB = await t
      .http()
      .get("/api/v1/budgets/status?month=2026-04-15")
      .set("Cookie", b.cookie)
      .expect(200);
    expect(JSON.stringify(seenByB.body)).not.toContain(category);
  });
});
