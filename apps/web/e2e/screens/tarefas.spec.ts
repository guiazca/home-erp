import { expect, test } from './coverage.fixture';
import { resetDevelopmentDatabase } from './reset-database';
import { registerAccount } from './auth.helper';

// Screen test: Tarefas da família (FamilyTasksPage). Synthetic data only.

test.use({ baseURL: process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}` });

const OWNER = {
  name: 'Dono sintético',
  household: 'Agregado de tarefas sintético',
  email: 'tarefas.teste@example.com',
  password: 'palavra-passe-de-teste-123',
};

test.beforeAll(() => {
  resetDevelopmentDatabase();
});

test('acrescenta, conclui, volta a planear, corrige e apaga uma tarefa', async ({ page }) => {
  await registerAccount(page, OWNER);
  expect((await page.request.post('/api/v1/apps/family-tasks/install', { data: {} })).ok()).toBeTruthy();
  await page.goto('/tarefas');

  const planned = page.getByRole('region', { name: 'Planeadas' });
  const done = page.getByRole('region', { name: 'Feitas' });
  const add = async (title: string) => {
    await page.getByLabel('Nova tarefa').fill(title);
    await page.getByRole('button', { name: 'Acrescentar' }).click();
  };
  await add('Trocar a lampada do corredor');
  await expect(planned.getByText('Trocar a lampada do corredor')).toBeVisible();
  await add('trocar a lampada do corredor');
  await expect(page.getByText('Esta tarefa já está planeada.')).toBeVisible();
  await expect(planned.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: 'Marcar «Trocar a lampada do corredor» como feita' }).click();
  await expect(done.getByText(/^Feita em .*, por Dono sintético$/)).toBeVisible();
  await page.getByRole('button', { name: 'Voltar a planear «Trocar a lampada do corredor»' }).click();
  await page.getByRole('button', { name: 'Corrigir «Trocar a lampada do corredor»' }).click();
  await page.getByLabel('Texto da tarefa').fill('Trocar a lâmpada do corredor');
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(planned.getByText('Trocar a lâmpada do corredor')).toBeVisible();

  await page.getByRole('button', { name: 'Apagar «Trocar a lâmpada do corredor»' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Apagar' }).click();
  await expect(planned.getByText('Não há tarefas planeadas.')).toBeVisible();
});
