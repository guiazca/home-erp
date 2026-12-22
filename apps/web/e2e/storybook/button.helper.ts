import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `Button`. */
export class ButtonHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async click(): Promise<void> {
    await this.root.click();
  }

  async text(): Promise<string> {
    return (await this.root.textContent())?.trim() ?? '';
  }

  /** True while the button shows its busy state (`aria-busy`). */
  async isBusy(): Promise<boolean> {
    return (await this.root.getAttribute('aria-busy')) === 'true';
  }
}
