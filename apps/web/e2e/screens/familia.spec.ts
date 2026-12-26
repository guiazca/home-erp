import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { loginAs, registerAccount } from './auth.helper';
import { goToScreen } from './navigation.helper';

// Screen test: Família (FamilyPage, /familia).
// Starts from an empty development database. The first user is created through
// the app's own registration and is the instance administrator. Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5173}` });
test.describe.configure({ mode: 'serial' });

const ACCOUNT = {
  name: 'Conta de teste',
  household: 'Agregado sintético',
  email: 'familia.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

const NEW_PERSON = 'Pessoa sintética';

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('o administrador vê as pessoas, cria uma nova e vê os convites vazios', async ({ page }) => {
  await registerAccount(page, ACCOUNT);
  await goToScreen(page, 'Família');
  await expect(page.getByRole('heading', { level: 1, name: 'Família' })).toBeVisible();

  const people = page.getByRole('table', { name: 'Pessoas do agregado' });
  // The name cell also holds the «Eu» badge; the actions cell starts with «Editar», so anchor the start.
  await expect(people.getByRole('cell', { name: new RegExp(`^${ACCOUNT.name}`) })).toBeVisible();
  await expect(people.getByText('Eu', { exact: true })).toBeVisible();
  await expect(people.getByText('Com acesso', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Nova pessoa', exact: true }).click();
  await page.getByLabel('Nome', { exact: true }).fill(NEW_PERSON);
  await page.getByLabel('Relação (opcional)').fill('Familiar sintético');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/people') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(people.getByRole('cell', { name: new RegExp(`^${NEW_PERSON}`) })).toBeVisible();
  await expect(people.getByText('Sem acesso', { exact: true })).toBeVisible();

  await expect(page.getByRole('heading', { level: 2, name: 'Convites' })).toBeVisible();
  await expect(page.getByText('Ainda não há convites.', { exact: true })).toBeVisible();
});

test('uma falha ao carregar as pessoas é dita, não mostra uma tabela vazia', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/people*', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Erro', status: 500, detail: 'Falha fictícia do servidor.' }),
    }),
  );
  await goToScreen(page, 'Família');
  await expect(page.getByRole('alert').first()).toContainText('Falha fictícia do servidor.');
  await expect(page.getByRole('table', { name: 'Pessoas do agregado' })).toHaveCount(0);
  await page.unroute('**/api/v1/people*');
});

test('edita a relação de uma pessoa, arquiva-a e reativa-a', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Família');
  const people = page.getByRole('table', { name: 'Pessoas do agregado' });
  const newPersonRow = people.getByRole('row').filter({ hasText: NEW_PERSON });
  await expect(newPersonRow).toBeVisible();

  await page.getByRole('button', { name: `Editar ${NEW_PERSON}`, exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar pessoa', exact: true })).toBeVisible();
  await page.getByLabel('Relação (opcional)', { exact: true }).fill('Parente editado');
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/people\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    page.getByRole('button', { name: 'Guardar', exact: true }).click(),
  ]);
  await expect(page.getByRole('heading', { level: 2, name: 'Editar pessoa', exact: true })).toHaveCount(0);
  await expect(newPersonRow).toContainText('Parente editado');

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/people\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    newPersonRow.getByRole('button', { name: 'Arquivar', exact: true }).click(),
  ]);
  await expect(newPersonRow.getByText('Arquivada', { exact: true })).toBeVisible();

  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/people\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH' && r.ok()),
    newPersonRow.getByRole('button', { name: 'Reativar', exact: true }).click(),
  ]);
  await expect(newPersonRow.getByText('Arquivada', { exact: true })).toHaveCount(0);
});

test('o formulário de edição cancela sem gravar, e a própria pessoa pode mudar o seu nome', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Família');
  const people = page.getByRole('table', { name: 'Pessoas do agregado' });
  const ownRow = people.getByRole('row').filter({ hasText: ACCOUNT.name });

  await page.getByRole('button', { name: `Editar ${ACCOUNT.name}`, exact: true }).click();
  await expect(page.getByLabel('Nome', { exact: true })).toBeEnabled();
  await page.getByLabel('Nome', { exact: true }).fill('Nome que não se grava');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Editar pessoa', exact: true })).toHaveCount(0);
  await expect(ownRow).toContainText(ACCOUNT.name);
  await expect(people.getByText('Nome que não se grava')).toHaveCount(0);
});

test('um convite mostra o link uma vez, aparece por usar e pode ser anulado', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await goToScreen(page, 'Família');
  await expect(page.getByRole('heading', { level: 2, name: 'Convites' })).toBeVisible();

  await page.getByLabel('Só este email (opcional)', { exact: true }).fill('convite.sintetico@example.com');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/v1/invites') && r.request().method() === 'POST' && r.ok()),
    page.getByRole('button', { name: 'Criar convite', exact: true }).click(),
  ]);

  // The link is the only place the token shows: it is copied now, with the notice that it is not shown again.
  await expect(page.getByText('Copie agora:', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Link do convite', { exact: true })).toHaveValue(/\/#convite=.+/);

  const invites = page.getByRole('table', { name: 'Convites' });
  const row = invites.getByRole('row').filter({ hasText: 'convite.sintetico@example.com' });
  await expect(row.getByText('Por usar', { exact: true })).toBeVisible();
  await Promise.all([
    page.waitForResponse((r) => /\/api\/v1\/invites\/[^/]+\/revoke$/.test(r.url()) && r.ok()),
    row.getByRole('button', { name: 'Anular', exact: true }).click(),
  ]);
  await expect(row.getByText('Anulado', { exact: true })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Anular', exact: true })).toHaveCount(0);
});

test('uma falha ao criar o convite é dita no formulário e o email fica escrito', async ({ page }) => {
  await loginAs(page, ACCOUNT);
  await page.route('**/api/v1/invites', (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    return route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ title: 'Convite recusado', status: 422, detail: 'Falha fictícia ao criar o convite.' }),
    });
  });
  await goToScreen(page, 'Família');
  await page.getByLabel('Só este email (opcional)', { exact: true }).fill('falha.sintetica@example.com');
  await page.getByRole('button', { name: 'Criar convite', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Falha fictícia ao criar o convite.' })).toBeVisible();
  await expect(page.getByLabel('Só este email (opcional)', { exact: true })).toHaveValue('falha.sintetica@example.com');
  await expect(page.getByLabel('Link do convite', { exact: true })).toHaveCount(0);
  await page.unroute('**/api/v1/invites');
});
