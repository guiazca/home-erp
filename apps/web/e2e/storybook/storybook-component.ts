import type { Locator, Page } from '@playwright/test';

/**
 * Base for the helpers of the UI components. A helper drives one component, given the
 * locator the caller chose, so a test reads the same for a story or a screen of the app:
 *
 *   await page.goto(storyUrl('campos-textfield--vazio'));
 *   const nome = new TextFieldHelper(page, page.getByTestId('campo-nome'));
 *   await nome.fill('Conta');
 */
export class StorybookComponent {
  constructor(
    protected readonly page: Page,
    protected readonly target: Locator,
  ) {}

  /** The component itself, as located by the caller. */
  protected get root(): Locator {
    return this.target;
  }

  /** Waits until the component is rendered and visible. */
  async waitUntilLoaded(): Promise<void> {
    await this.root.waitFor({ state: 'visible' });
  }

  /** True when the component is rendered and visible, without waiting for it. */
  async isLoaded(): Promise<boolean> {
    return this.root.isVisible();
  }

  async isDisabled(): Promise<boolean> {
    return this.root.isDisabled();
  }
}

/**
 * URL of a story rendered alone in the Storybook iframe. The id is the one the
 * Storybook shows (for example `actions-button--primario`).
 */
export function storyUrl(storyId: string): string {
  return `/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`;
}
