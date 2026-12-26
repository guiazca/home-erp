import { expect, type Page } from '@playwright/test';

// Moves between screens the way a user does: through the main menu, not by typing URLs.

/**
 * Opens a screen from the main menu. On narrow screens the menu is collapsed behind
 * its "Menu" button, so that button is pressed first when it is showing.
 *
 * `label` is the text of the menu link, for example 'Contas'. It must match the whole link name,
 * apart from the count badge that some links show.
 */
export async function goToScreen(page: Page, label: string): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  const menu = page.getByRole('navigation', { name: 'Principal', exact: true });
  // Wait until the layout shows one of them: a check made before the render would skip the click.
  await expect(toggle.or(menu).first()).toBeVisible();
  if (await toggle.isVisible()) {
    await toggle.click();
  }
  // A link with a count badge (for example 'Precisa de atenção 1 itens por rever') has the
  // count in its accessible name, so the badged form is matched too: the label, then a number.
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const link = menu.getByRole('link', { name: new RegExp(`^(${escaped}|${escaped} \\d.*)$`) });
  await link.click();
}
