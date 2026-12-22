import type { Locator, Page } from '@playwright/test';

/**
 * How a helper finds its component: by the `data-testid` the story renders, or by a
 * locator the caller already has (for example `page.getByLabel(...)` in a screen test).
 */
export type ComponentTarget = string | Locator;

/**
 * Base for the helpers of the UI components. A helper drives one component, and a test
 * reads the same whether the component is a story or a screen of the app:
 *
 *   await page.goto(storyUrl('campos-textfield--vazio'));
 *   const nome = new TextFieldHelper(page, 'campo-nome');            // by test id
 *   const nome = new TextFieldHelper(page, page.getByLabel('Nome'));  // by label
 *   await nome.fill('Conta');
 *
 * The story renders the component with that test id (see `ui/stories/`).
 */
export class StorybookComponent {
  constructor(
    protected readonly page: Page,
    protected readonly target: ComponentTarget,
  ) {}

  /** The component itself: found by its test id, or the locator it was given. */
  protected get root(): Locator {
    return typeof this.target === 'string' ? this.page.getByTestId(this.target) : this.target;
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
