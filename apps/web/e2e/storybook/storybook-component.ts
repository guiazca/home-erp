import type { Locator, Page } from '@playwright/test';

/**
 * Base for the helpers of the Storybook components. A helper is built with the
 * `data-testid` of the component it drives, so a test reads as:
 *
 *   await page.goto(storyUrl('forms-textfield--vazio'));
 *   const nome = new TextFieldHelper(page, 'campo-nome');
 *   await nome.fill('Conta');
 *
 * The story renders the component with that test id (see `stories/`).
 */
export class StorybookComponent {
  constructor(
    protected readonly page: Page,
    protected readonly testId: string,
  ) {}

  /** The component itself, found by its test id. */
  protected get root(): Locator {
    return this.page.getByTestId(this.testId);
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
