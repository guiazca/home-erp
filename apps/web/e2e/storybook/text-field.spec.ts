import { expect, test } from '@playwright/test';
import { storyUrl } from './storybook-component';
import { TextFieldHelper } from './text-field.helper';

// Storybook helpers against a real story: the same helper drives the component
// found by its test id and by a locator the caller already has.

test.describe('TextFieldHelper', () => {
  test('encontra o campo pelo test id que a story renderiza', async ({ page }) => {
    await page.goto(storyUrl('campos-textfield--vazio'));
    const nome = new TextFieldHelper(page, page.getByTestId('campo-nome'));
    await nome.waitUntilLoaded();
    expect(await nome.isLoaded()).toBe(true);
    await nome.fill('Conta sintética');
    expect(await nome.value()).toBe('Conta sintética');
  });

  test('encontra o mesmo campo por um locator de rótulo', async ({ page }) => {
    await page.goto(storyUrl('campos-textfield--vazio'));
    const nome = new TextFieldHelper(page, page.getByLabel('Nome da conta', { exact: true }));
    await nome.waitUntilLoaded();
    await nome.fill('Conta por rótulo');
    expect(await nome.value()).toBe('Conta por rótulo');
    await nome.clear();
    expect(await nome.value()).toBe('');
  });

  test('um campo desativado é lido como desativado', async ({ page }) => {
    await page.goto(storyUrl('campos-textfield--desativado'));
    const nome = new TextFieldHelper(page, page.getByTestId('campo-nome'));
    await nome.waitUntilLoaded();
    expect(await nome.isDisabled()).toBe(true);
  });
});
