import { expect, type Page } from '@playwright/test';

// Moves between screens the way a user does: through the main menu, not by typing URLs.

/** Screens of the platform: they are in the menu of the home screen, not inside an application. */
const PLATFORM_SCREENS = new Set(['Família', 'O meu perfil', 'Configurações']);

/** The application a screen belongs to, by the name on its square of the home screen. */
const APP_OF_SCREEN: Record<string, string> = { 'Seguidor de preços': 'Seguidor de preços' };
const DEFAULT_APP = 'Financeiro';

const mainMenu = (page: Page) => page.getByRole('navigation', { name: 'Principal', exact: true });

/** Shows the main menu: on narrow screens it is collapsed behind its "Menu" button. */
async function openMenu(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  const menu = mainMenu(page);
  // Wait until the layout shows one of them: a check made before the render would skip the click.
  await expect(toggle.or(menu).first()).toBeVisible();
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  await expect(menu).toBeVisible();
}

/**
 * After moving to another page: on narrow screens the menu closes itself, a moment after the
 * page changes. Waiting for that keeps the next step from reading the menu as still open.
 */
async function menuSettled(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Menu', exact: true });
  if (await toggle.isVisible()) {
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  }
}

/**
 * Opens a screen from the main menu, the way a user does. The menu only lists where the person
 * is: inside an application, that application; on the home screen and the platform pages, the
 * platform. So when the screen is not in the menu, the person first goes back to the home screen
 * («Todos os módulos») and, for a screen of an application, enters it by its square.
 *
 * `label` is the text of the menu link, for example 'Contas'. It must match the whole link name,
 * apart from the count badge that some links show.
 */
export async function goToScreen(page: Page, label: string): Promise<void> {
  // A link with a count badge (for example 'Precisa de atenção 1 itens por rever') has the
  // count in its accessible name, so the badged form is matched too: the label, then a number.
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const link = mainMenu(page).getByRole('link', { name: new RegExp(`^(${escaped}|${escaped} \\d.*)$`) });

  await openMenu(page);
  if ((await link.count()) === 0) {
    const back = mainMenu(page).getByRole('link', { name: 'Todos os módulos', exact: true });
    if ((await back.count()) > 0) {
      await back.click();
      await expect(page.getByRole('heading', { level: 1, name: 'Módulos', exact: true })).toBeVisible();
      await menuSettled(page);
    }
    if (!PLATFORM_SCREENS.has(label)) {
      const app = APP_OF_SCREEN[label] ?? DEFAULT_APP;
      await page.getByRole('main').getByRole('link', { name: app, exact: true }).click();
      await page.waitForURL((url) => url.pathname !== '/');
      await menuSettled(page);
    }
    await openMenu(page);
  }
  await link.click();
}
