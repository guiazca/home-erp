/**
 * Dados de demonstração.
 *
 * TODOS os dados aqui são sintéticos. Nenhum dado pessoal real entra em seeds,
 * fixtures ou testes — invariante I5.
 *
 * Idempotente: correr duas vezes não duplica. Se o household de demonstração já
 * existir, é removido e recriado do zero.
 *
 *   pnpm db:seed
 *
 * Credenciais: demo@home-erp.local / demonstracao-local-123
 */

import { PrismaClient, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { v7 as uuidv7 } from 'uuid';
import { isLocalDatabaseUrl, selectDemoHouseholdIdsToRemove } from './seed-safety';

const prisma = new PrismaClient();

const DEMO_EMAIL = 'demo@home-erp.local';
const DEMO_PASSWORD = 'demonstracao-local-123';
const DEMO_HOUSEHOLD_NAME = 'Casa de Demonstração';

const id = (): string => uuidv7();
const d = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
const dec = (v: string): Prisma.Decimal => new Prisma.Decimal(v);

/**
 * Instance administrator for the development database. Registration through the app
 * makes the first user the administrator; the seed creates the demo account directly,
 * so it must assign the role itself, or nobody can manage invites or settings.
 *
 * - Never replaces an administrator that is already set (a real one, or the demo
 *   account when it was set before the cleanup above removed it).
 * - Without an administrator, and with other users present, it does not hand the
 *   role to the demo account, whose password is public.
 */
async function assignDemoInstanceAdmin(userId: string, demoWasAdmin: boolean): Promise<void> {
  const settings = await prisma.instanceSettings.upsert({
    where: { id: 1 },
    create: { id: 1 },
    update: {},
    select: { adminUserId: true },
  });
  if (settings.adminUserId !== null) {
    console.log('  administrador da instância mantido');
    return;
  }

  const otherUsers = await prisma.user.count({ where: { id: { not: userId } } });
  if (otherUsers > 0 && !demoWasAdmin) {
    console.log(
      '  AVISO: a base tem outros utilizadores e nenhum administrador da instância. ' +
        'A conta de demonstração não foi promovida; definir o administrador manualmente.',
    );
    return;
  }

  await prisma.instanceSettings.updateMany({
    where: { id: 1, adminUserId: null },
    data: { adminUserId: userId },
  });
  console.log('  administrador da instância: conta de demonstração');
}

async function main(): Promise<void> {
  // The API image ships this file; the seed must never write to a production instance.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('O seed de demonstração não corre com NODE_ENV=production.');
  }
  // The seed deletes data: it runs only against a database on this machine (FIN-41).
  if (!isLocalDatabaseUrl(process.env.DATABASE_URL)) {
    throw new Error('O seed de demonstração só corre com DATABASE_URL apontada a localhost, 127.0.0.1 ou ::1.');
  }
  console.log('A preparar dados de demonstração…');

  // --- Limpeza idempotente --------------------------------------------------
  const existing = await prisma.user.findUnique({
    where: { email: DEMO_EMAIL },
    include: { memberships: { include: { household: { select: { name: true, _count: { select: { memberships: true } } } } } } },
  });
  const previousAdminId = (
    await prisma.instanceSettings.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
      select: { adminUserId: true },
    })
  ).adminUserId;
  const demoWasAdmin = existing !== null && previousAdminId === existing.id;

  if (existing) {
    // One transaction: a failure leaves the previous demo data intact.
    // Only the demo household this seed created: a shared or differently named one stays.
    const householdIds = selectDemoHouseholdIdsToRemove(
      existing.memberships.map((m) => ({
        householdId: m.householdId,
        householdName: m.household.name,
        memberCount: m.household._count.memberships,
      })),
      DEMO_HOUSEHOLD_NAME,
    );
    await prisma.$transaction(
      async (tx) => {
        for (const householdId of householdIds) {
          // Dependency order matters wherever a foreign key does not cascade.
          await tx.refundLink.deleteMany({ where: { householdId } });
          // A transfer pair restricts the deletion of its transactions.
          await tx.transferPair.deleteMany({ where: { householdId } });
          await tx.transaction.deleteMany({ where: { householdId } });
          await tx.installment.deleteMany({ where: { plan: { householdId } } });
          await tx.installmentPlan.deleteMany({ where: { householdId } });
          await tx.cardStatement.deleteMany({ where: { card: { householdId } } });
          await tx.card.deleteMany({ where: { householdId } });
          await tx.expectedCharge.deleteMany({ where: { rule: { householdId } } });
          await tx.recurringRule.deleteMany({ where: { householdId } });
          await tx.billLine.deleteMany({ where: { bill: { householdId } } });
          await tx.bill.deleteMany({ where: { householdId } });
          await tx.contract.deleteMany({ where: { householdId } });
          await tx.provider.deleteMany({ where: { householdId } });
          await tx.financialAccount.deleteMany({ where: { householdId } });
          // Budget lines restrict the deletion of their category.
          await tx.budget.deleteMany({ where: { householdId } });
          // No foreign key to the household: these would be left orphaned.
          await tx.categorizationRule.deleteMany({ where: { householdId } });
          await tx.category.deleteMany({ where: { householdId, parentId: { not: null } } });
          await tx.category.deleteMany({ where: { householdId } });
          await tx.merchant.deleteMany({ where: { householdId } });
          // Audit events are append-only: they leave with the household, by cascade.
          await tx.household.delete({ where: { id: householdId } });
        }
        await tx.session.deleteMany({ where: { userId: existing.id } });
        await tx.user.delete({ where: { id: existing.id } });
      },
      { timeout: 60_000 },
    );
    console.log('  household de demonstração anterior removido');
  }

  // --- Utilizador e household ----------------------------------------------
  const userId = id();
  const householdId = id();

  await prisma.user.create({
    data: {
      id: userId,
      email: DEMO_EMAIL,
      passwordHash: await argon2.hash(DEMO_PASSWORD, {
        type: argon2.argon2id,
        memoryCost: 19456,
        timeCost: 2,
        parallelism: 1,
      }),
      displayName: 'Utilizador de Demonstração',
    },
  });

  await assignDemoInstanceAdmin(userId, demoWasAdmin);

  await prisma.household.create({
    data: { id: householdId, name: 'Casa de Demonstração', baseCurrency: 'EUR' },
  });

  const personId = id();
  await prisma.person.create({ data: { id: personId, householdId, displayName: 'Utilizador de Demonstração' } });
  await prisma.householdMembership.create({
    data: { id: id(), householdId, userId, role: 'OWNER', personId },
  });

  // --- Categorias -----------------------------------------------------------
  const categoryIds: Record<string, string> = {};

  const groups: Array<{ name: string; type: 'INCOME' | 'EXPENSE'; children: string[] }> = [
    { name: 'Moradia', type: 'EXPENSE', children: ['Renda', 'Eletricidade', 'Água', 'Internet'] },
    { name: 'Alimentação', type: 'EXPENSE', children: ['Supermercado', 'Restaurantes'] },
    { name: 'Transporte', type: 'EXPENSE', children: ['Combustível', 'Portagens'] },
    { name: 'Assinaturas', type: 'EXPENSE', children: ['Streaming', 'Ginásio'] },
    { name: 'Compras', type: 'EXPENSE', children: ['Eletrónica', 'Vestuário'] },
    { name: 'Impostos e taxas', type: 'EXPENSE', children: ['Taxas bancárias'] },
    { name: 'Rendimentos', type: 'INCOME', children: ['Salário', 'Reembolsos'] },
  ];

  for (const [groupIndex, group] of groups.entries()) {
    const parentId = id();
    await prisma.category.create({
      data: { id: parentId, householdId, name: group.name, type: group.type, sortOrder: groupIndex },
    });
    categoryIds[group.name] = parentId;
    for (const [childIndex, child] of group.children.entries()) {
      const childId = id();
      await prisma.category.create({
        data: {
          id: childId,
          householdId,
          parentId,
          name: child,
          type: group.type,
          sortOrder: childIndex,
        },
      });
      categoryIds[child] = childId;
    }
  }

  // --- Instituições e contas ------------------------------------------------
  const bankPt = id();
  await prisma.institution.create({
    data: { id: bankPt, householdId, name: 'Banco Exemplo PT', country: 'PT', timezone: 'Europe/Lisbon' },
  });

  const bankBr = id();
  await prisma.institution.create({
    data: { id: bankBr, householdId, name: 'Banco Exemplo BR', country: 'BR', timezone: 'America/Sao_Paulo' },
  });

  const accCorrente = id();
  const accPoupanca = id();
  const accBrasil = id();

  await prisma.financialAccount.createMany({
    data: [
      {
        id: accCorrente,
        householdId,
        institutionId: bankPt,
        name: 'Conta Corrente',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        country: 'PT',
        openingBalance: dec('4200.00'),
        openingBalanceDate: d('2026-01-01'),
        sortOrder: 1,
      },
      {
        id: accPoupanca,
        householdId,
        institutionId: bankPt,
        name: 'Poupança',
        kind: 'ASSET',
        type: 'SAVINGS',
        currency: 'EUR',
        country: 'PT',
        openingBalance: dec('11500.00'),
        openingBalanceDate: d('2026-01-01'),
        sortOrder: 2,
      },
      {
        // Conta internacional como cenário NORMAL, não exceção.
        id: accBrasil,
        householdId,
        institutionId: bankBr,
        name: 'Conta Brasil',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'BRL',
        country: 'BR',
        openingBalance: dec('18400.00'),
        openingBalanceDate: d('2026-01-01'),
        sortOrder: 3,
      },
    ],
  });

  // --- Cartão ---------------------------------------------------------------
  const cardAccountId = id();
  const cardId = id();

  await prisma.financialAccount.create({
    data: {
      id: cardAccountId,
      householdId,
      institutionId: bankPt,
      name: 'Cartão Principal',
      kind: 'LIABILITY',
      type: 'CREDIT_CARD',
      currency: 'EUR',
      country: 'PT',
      openingBalance: dec('0'),
      openingBalanceDate: d('2026-01-01'),
      sortOrder: 4,
    },
  });

  await prisma.card.create({
    data: {
      id: cardId,
      householdId,
      accountId: cardAccountId,
      institutionId: bankPt,
      paymentAccountId: accCorrente,
      name: 'Cartão Principal',
      lastFour: '4321',
      creditLimit: dec('4000.00'),
      currency: 'EUR',
      issuerCountry: 'PT',
      closingDay: 25,
      dueDay: 8,
    },
  });

  // --- Comerciantes ---------------------------------------------------------
  const merchants: Record<string, string> = {};
  for (const name of ['Continente', 'Galp', 'Netflix', 'Worten', 'EDP', 'Águas de Lisboa']) {
    const merchantId = id();
    await prisma.merchant.create({
      data: { id: merchantId, householdId, name, normalizedName: name.toLowerCase() },
    });
    merchants[name] = merchantId;
  }

  // --- Transações -----------------------------------------------------------
  let created = 0;

  const expense = async (
    date: string,
    description: string,
    amount: string,
    category: string,
    accountId: string,
    merchant?: string,
    cardStatementId?: string,
  ): Promise<void> => {
    await prisma.transaction.create({
      data: {
        id: id(),
        householdId,
        kind: 'EXPENSE',
        status: 'CLEARED',
        description,
        date: d(date),
        merchantId: merchant ? merchants[merchant] : undefined,
        cardStatementId,
        postings: {
          create: [
            { id: id(), accountId, amount: dec(`-${amount}`), currency: 'EUR' },
            { id: id(), categoryId: categoryIds[category], amount: dec(amount), currency: 'EUR' },
          ],
        },
      },
    });
    created += 1;
  };

  const income = async (date: string, description: string, amount: string, category: string, accountId: string): Promise<void> => {
    await prisma.transaction.create({
      data: {
        id: id(),
        householdId,
        kind: 'INCOME',
        status: 'CLEARED',
        description,
        date: d(date),
        postings: {
          create: [
            { id: id(), accountId, amount: dec(amount), currency: 'EUR' },
            { id: id(), categoryId: categoryIds[category], amount: dec(`-${amount}`), currency: 'EUR' },
          ],
        },
      },
    });
    created += 1;
  };

  // Três meses de histórico — o suficiente para comparações mensais terem base.
  for (const [monthIndex, month] of ['06', '07', '08'].entries()) {
    await income(`2026-${month}-01`, 'Salário', '3200.00', 'Salário', accCorrente);
    await expense(`2026-${month}-02`, 'Renda da casa', '950.00', 'Renda', accCorrente);
    await expense(`2026-${month}-05`, 'Compras da semana', '148.30', 'Supermercado', accCorrente, 'Continente');
    await expense(`2026-${month}-12`, 'Compras da semana', '132.75', 'Supermercado', accCorrente, 'Continente');
    await expense(`2026-${month}-18`, 'Abastecimento', '72.40', 'Combustível', accCorrente, 'Galp');
    await expense(`2026-${month}-06`, 'Internet e TV', '39.99', 'Internet', accCorrente);
    await expense(`2026-${month}-08`, 'Streaming', '13.99', 'Streaming', accCorrente, 'Netflix');

    // A eletricidade sobe ao longo dos meses — matéria-prima para deteção de
    // divergências quando esse módulo entrar.
    const electricity = ['82.10', '95.80', '119.30'][monthIndex]!;
    await expense(`2026-${month}-14`, 'Eletricidade', electricity, 'Eletricidade', accCorrente, 'EDP');
  }

  // Transferência: NÃO é receita nem despesa.
  await prisma.transaction.create({
    data: {
      id: id(),
      householdId,
      kind: 'TRANSFER',
      status: 'CLEARED',
      description: 'Reforço da poupança',
      date: d('2026-08-06'),
      postings: {
        create: [
          { id: id(), accountId: accCorrente, amount: dec('-400.00'), currency: 'EUR' },
          { id: id(), accountId: accPoupanca, amount: dec('400.00'), currency: 'EUR' },
        ],
      },
    },
  });
  created += 1;

  // --- Compras no cartão ----------------------------------------------------
  const stmtAugId = id();
  await prisma.cardStatement.create({
    data: {
      id: stmtAugId,
      cardId,
      periodStart: d('2026-07-26'),
      periodEnd: d('2026-08-25'),
      closingDate: d('2026-08-25'),
      dueDate: d('2026-09-08'),
      currency: 'EUR',
      status: 'OPEN',
    },
  });

  await expense('2026-08-03', 'Jantar fora', '64.50', 'Restaurantes', cardAccountId, undefined, stmtAugId);
  await expense('2026-08-11', 'Camisola', '45.90', 'Vestuário', cardAccountId, undefined, stmtAugId);

  // --- Compra parcelada -----------------------------------------------------
  const planId = id();
  await prisma.installmentPlan.create({
    data: {
      id: planId,
      householdId,
      cardId,
      description: 'Portátil',
      merchantName: 'Worten',
      principalAmount: dec('1200.00'),
      financedAmount: dec('1200.00'),
      currency: 'EUR',
      installmentCount: 6,
      firstDueDate: d('2026-09-08'),
      purchaseDate: d('2026-08-12'),
    },
  });

  // 1200 / 6 = 200 exato; a lógica de resíduo é exercitada nos testes.
  for (let i = 0; i < 6; i++) {
    const dueMonth = 9 + i;
    const year = 2026 + Math.floor((dueMonth - 1) / 12);
    const month = ((dueMonth - 1) % 12) + 1;
    const dueDate = d(`${year}-${String(month).padStart(2, '0')}-08`);

    const closingMonth = month === 1 ? 12 : month - 1;
    const closingYear = month === 1 ? year - 1 : year;
    const closingDate = d(`${closingYear}-${String(closingMonth).padStart(2, '0')}-25`);

    let statementId: string;
    const existingStatement = await prisma.cardStatement.findUnique({
      where: { cardId_closingDate: { cardId, closingDate } },
      select: { id: true },
    });
    if (existingStatement) {
      statementId = existingStatement.id;
    } else {
      statementId = id();
      const periodStartMonth = closingMonth === 1 ? 12 : closingMonth - 1;
      const periodStartYear = closingMonth === 1 ? closingYear - 1 : closingYear;
      await prisma.cardStatement.create({
        data: {
          id: statementId,
          cardId,
          periodStart: d(`${periodStartYear}-${String(periodStartMonth).padStart(2, '0')}-26`),
          periodEnd: closingDate,
          closingDate,
          dueDate,
          currency: 'EUR',
          status: 'OPEN',
        },
      });
    }

    const installmentId = id();
    await prisma.installment.create({
      data: {
        id: installmentId,
        planId,
        sequence: i + 1,
        amount: dec('200.00'),
        currency: 'EUR',
        dueDate,
        status: 'BILLED',
        cardStatementId: statementId,
      },
    });

    await prisma.transaction.create({
      data: {
        id: id(),
        householdId,
        kind: 'EXPENSE',
        status: 'CLEARED',
        description: `Portátil (${i + 1}/6)`,
        date: dueDate,
        merchantId: merchants['Worten'],
        cardStatementId: statementId,
        installmentId,
        postings: {
          create: [
            { id: id(), accountId: cardAccountId, amount: dec('-200.00'), currency: 'EUR' },
            { id: id(), categoryId: categoryIds['Eletrónica'], amount: dec('200.00'), currency: 'EUR' },
          ],
        },
      },
    });
    created += 1;
  }

  // --- Recorrências (dimensão Expected) -------------------------------------
  const providerEdp = id();
  await prisma.provider.create({
    data: { id: providerEdp, householdId, name: 'EDP', serviceType: 'electricity', country: 'PT' },
  });

  const contractId = id();
  await prisma.contract.create({
    data: {
      id: contractId,
      householdId,
      providerId: providerEdp,
      name: 'Eletricidade — tarifa simples',
      contractedAmount: dec('85.00'),
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: d('2025-03-01'),
      autoRenew: true,
    },
  });

  // --- Faturas de eletricidade com leituras ---------------------------------
  // Três meses com tarifa a subir a partir de maio: é o material que torna a
  // decomposição consumo-versus-preço demonstrável.
  const electricityBills: Array<{
    period: [string, string];
    issue: string;
    due: string;
    total: string;
    prevReading: string;
    curReading: string;
    energy: string;
    unitPrice: string;
    taxes: string;
  }> = [
    {
      period: ['2026-06-01', '2026-06-30'],
      issue: '2026-07-02',
      due: '2026-07-14',
      total: '82.10',
      prevReading: '11968',
      curReading: '12209',
      energy: '70.10',
      unitPrice: '0.290871',
      taxes: '12.00',
    },
    {
      period: ['2026-07-01', '2026-07-31'],
      issue: '2026-08-02',
      due: '2026-08-14',
      total: '95.80',
      prevReading: '12209',
      curReading: '12480',
      energy: '83.80',
      unitPrice: '0.309225',
      taxes: '12.00',
    },
    {
      period: ['2026-08-01', '2026-08-31'],
      issue: '2026-09-02',
      due: '2026-09-14',
      total: '119.30',
      prevReading: '12480',
      curReading: '12769',
      energy: '106.30',
      unitPrice: '0.367820',
      taxes: '13.00',
    },
  ];

  for (const bill of electricityBills) {
    const billId = id();
    await prisma.bill.create({
      data: {
        id: billId,
        householdId,
        providerId: providerEdp,
        contractId,
        periodStart: d(bill.period[0]),
        periodEnd: d(bill.period[1]),
        issueDate: d(bill.issue),
        dueDate: d(bill.due),
        totalAmount: dec(bill.total),
        currency: 'EUR',
        previousReading: dec(bill.prevReading),
        currentReading: dec(bill.curReading),
        consumption: dec(String(Number(bill.curReading) - Number(bill.prevReading))),
        consumptionUnit: 'kWh',
        lines: {
          create: [
            {
              id: id(),
              description: 'Energia consumida',
              lineType: 'ENERGY',
              quantity: dec(String(Number(bill.curReading) - Number(bill.prevReading))),
              unit: 'kWh',
              unitPrice: dec(bill.unitPrice),
              amount: dec(bill.energy),
              currency: 'EUR',
              sortOrder: 0,
            },
            {
              id: id(),
              description: 'Taxas e impostos',
              lineType: 'TAX',
              amount: dec(bill.taxes),
              currency: 'EUR',
              sortOrder: 1,
            },
          ],
        },
      },
    });
  }

  const ruleInternet = id();
  await prisma.recurringRule.create({
    data: {
      id: ruleInternet,
      householdId,
      accountId: accCorrente,
      categoryId: categoryIds['Internet'],
      name: 'Internet e TV',
      expectedAmount: dec('39.99'),
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 6,
      startDate: d('2026-01-06'),
      toleranceDays: 5,
    },
  });

  const ruleElectricity = id();
  await prisma.recurringRule.create({
    data: {
      id: ruleElectricity,
      householdId,
      accountId: accCorrente,
      categoryId: categoryIds['Eletricidade'],
      contractId,
      name: 'Eletricidade',
      // Variável: o valor muda todos os meses. Sem valor esperado fixo.
      isVariable: true,
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: 14,
      startDate: d('2026-01-14'),
      toleranceDays: 7,
      variancePercent: dec('15'),
    },
  });

  // Cobranças esperadas para os próximos meses.
  for (const [ruleId, day, amount] of [
    [ruleInternet, 6, '39.99'],
    [ruleElectricity, 14, null],
  ] as Array<[string, number, string | null]>) {
    for (const month of ['09', '10']) {
      await prisma.expectedCharge.create({
        data: {
          id: id(),
          ruleId,
          dueDate: d(`2026-${month}-${String(day).padStart(2, '0')}`),
          expectedAmount: amount ? dec(amount) : null,
          currency: 'EUR',
          status: 'EXPECTED',
        },
      });
    }
  }

  // --- Recalcular totais das faturas ---------------------------------------
  const statements = await prisma.cardStatement.findMany({ where: { cardId }, select: { id: true } });
  for (const statement of statements) {
    const purchases = await prisma.posting.aggregate({
      where: {
        accountId: cardAccountId,
        transaction: { cardStatementId: statement.id, status: { not: 'CANCELLED' } },
      },
      _sum: { amount: true },
    });
    await prisma.cardStatement.update({
      where: { id: statement.id },
      data: { totalAmount: (purchases._sum.amount ?? dec('0')).negated() },
    });
  }

  console.log(`  ${created} transações criadas`);
  console.log(`  ${statements.length} faturas de cartão`);
  console.log('');
  console.log('Pronto. Entrar com:');
  console.log(`  email:    ${DEMO_EMAIL}`);
  console.log(`  password: ${DEMO_PASSWORD}`);
}

main()
  .catch((error: unknown) => {
    console.error('Seed falhou:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
