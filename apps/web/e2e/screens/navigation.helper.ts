import type { Page } from '@playwright/test';

// Moves between screens the way a user does: through the main menu, not by typing URLs.

/**
 * Opens a screen from the main menu. On narrow screens the menu is collapsed behind
 * its "Menu" button, so that button is pressed first when it is showing.
 *
 * `label` is the text of the menu link, for example 'Contas'. It must match exactly.
 */
export async function goToScreen(page: Page, label: string): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  if (await toggle.isVisible()) {
    await toggle.click();
  }
  const menu = page.getByRole('navigation', { name: 'Principal', exact: true });
  await menu.getByRole('link', { name: label, exact: true }).click();
}
