import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  openRegistration,
  signUp,
  startApp,
  type Session,
  type TestApp,
} from "./app";

/**
 * Autenticação e autorização pela rota HTTP real (invariantes I2 e I3). O que só o
 * arranque completo exercita: o guard global, a sessão por cookie, a recusa de
 * escrita a quem só lê, a proteção CSRF por origem e os erros sem detalhe interno.
 */
let t: TestApp;
let owner: Session;

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  // O limite de tentativas conta falhas recentes do endereço e da conta. Os outros
  // testes da suíte também falham logins; a base é descartável, por isso limpa-se.
  await t.prisma.credentialFailure.deleteMany();
  owner = await signUp(t, "Auth Owner");
});

afterAll(async () => {
  await t?.close();
});

describe("sessão e guard global", () => {
  it("recusa uma rota protegida sem sessão, com 401 e sem detalhe interno", async () => {
    const res = await t.http().get("/api/v1/accounts").expect(401);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|at .*\.ts:/);
  });

  it("recusa um token de sessão que não existe", async () => {
    await t
      .http()
      .get("/api/v1/accounts")
      .set("Cookie", `home_erp_session=${"x".repeat(48)}`)
      .expect(401);
  });

  it("recusa um cookie demasiado curto para ser um token", async () => {
    await t
      .http()
      .get("/api/v1/accounts")
      .set("Cookie", "home_erp_session=curto")
      .expect(401);
  });

  it("o registo devolve a sessão, a casa e o papel de dono, sem permissão só de leitura", async () => {
    const res = await t
      .http()
      .get("/api/v1/auth/me")
      .set("Cookie", owner.cookie)
      .expect(200);
    expect(res.body.household.id).toBe(owner.householdId);
    expect(res.body.role).toBe("OWNER");
    expect(res.body.readOnly).toBe(false);
    expect(res.body.user).not.toHaveProperty("passwordHash");
  });

  it("a rota pública de saúde responde sem sessão", async () => {
    await t.http().get("/health/live").expect(200);
  });

  it("uma rota inexistente responde 404 sem revelar a framework", async () => {
    const res = await t
      .http()
      .get("/api/v1/nao-existe")
      .set("Cookie", owner.cookie)
      .expect(404);
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("validação de entrada na autenticação", () => {
  it("rejeita um email inválido no registo com 400 e a mensagem do DTO", async () => {
    const res = await t
      .http()
      .post("/api/v1/auth/register")
      .send({
        email: "nao-e-email",
        password: "senha-fake-123",
        displayName: "Teste",
      })
      .expect(400);
    expect(res.body.fieldCodes.email).toEqual(["VALIDATION_EMAIL_NOT_VALID"]);
    expect(res.body.errors.email).toEqual(["Indique um endereço de email válido."]);
  });

  it("rejeita uma palavra-passe curta no registo", async () => {
    const res = await t
      .http()
      .post("/api/v1/auth/register")
      .send({
        email: "curta@example.test",
        password: "curta",
        displayName: "Teste",
      })
      .expect(400);
    expect(res.body.fieldCodes.password).toEqual(["VALIDATION_PASSWORD_LENGTH"]);
    expect(res.body.errors.password).toEqual(["A palavra-passe tem de ter entre 12 e 200 caracteres."]);
  });

  it("recusa um campo desconhecido em vez de o ignorar em silêncio", async () => {
    await t
      .http()
      .post("/api/v1/auth/login")
      .send({
        email: owner.email,
        password: "senha-fake-123",
        perfil: "ADMIN",
      })
      .expect(400);
  });

  it("recusa um byte NUL no corpo", async () => {
    await t
      .http()
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email":"a@example.test","password":"x\\u0000y"}')
      .expect(400);
  });
});

describe("credenciais", () => {
  it("a palavra-passe errada e a conta inexistente dão a mesma resposta (sem enumerar contas)", async () => {
    const wrong = await t
      .http()
      .post("/api/v1/auth/login")
      .send({ email: owner.email, password: "senha-fake-errada-999999" })
      .expect(401);
    const unknown = await t
      .http()
      .post("/api/v1/auth/login")
      .send({
        email: "ninguem.aqui@example.test",
        password: "senha-fake-errada-999999",
      })
      .expect(401);
    // O correlationId é único por pedido; o resto da resposta tem de ser idêntico.
    const { correlationId: _a, ...wrongBody } = wrong.body;
    const { correlationId: _b, ...unknownBody } = unknown.body;
    expect(wrongBody).toEqual(unknownBody);
    expect(wrongBody.detail).toBe("Credenciais inválidas.");
  });

  it("o logout termina a sessão: o cookie antigo deixa de servir", async () => {
    const s = await signUp(t, "Logout");
    await t
      .http()
      .post("/api/v1/auth/logout")
      .set("Cookie", s.cookie)
      .expect(204);
    await t.http().get("/api/v1/auth/me").set("Cookie", s.cookie).expect(401);
  });

  it("um pedido de outra origem que altera dados é recusado (CSRF, I3)", async () => {
    const res = await t
      .http()
      .post("/api/v1/auth/login")
      .set("Origin", "https://atacante.example")
      .send({ email: owner.email, password: "senha-fake-123" })
      .expect(403);
    expect(res.body.title).toBe("Sem permissão");
    expect(res.body.detail).toBe("Pedido recusado: não vem do endereço do próprio ERP.");
  });
});

describe("papel só de leitura", () => {
  it("lê, não escreve, e pode terminar a própria sessão", async () => {
    const viewer = await signUp(t, "Viewer");
    await t.prisma.householdMembership.updateMany({
      where: { userId: viewer.userId, householdId: viewer.householdId },
      data: { role: "VIEWER" },
    });

    const me = await t
      .http()
      .get("/api/v1/auth/me")
      .set("Cookie", viewer.cookie)
      .expect(200);
    expect(me.body.readOnly).toBe(true);

    await t
      .http()
      .get("/api/v1/accounts")
      .set("Cookie", viewer.cookie)
      .expect(200);

    const refused = await t
      .http()
      .post("/api/v1/accounts")
      .set("Cookie", viewer.cookie)
      .send({})
      .expect(403);
    expect(refused.body.detail).toContain("só de leitura");

    await t
      .http()
      .post("/api/v1/auth/logout")
      .set("Cookie", viewer.cookie)
      .expect(204);
  });
});
