import type { Locator, Page } from '@playwright/test';
import { StorybookComponent } from './storybook-component';

/** Helper for `Checkbox`. The test id is set on the `<input type="checkbox">`. */
export class CheckboxHelper extends StorybookComponent {
  constructor(page: Page, target: Locator) {
    super(page, target);
  }

  async check(): Promise<void> {
    await this.root.check();
  }

  async uncheck(): Promise<void> {
    await this.root.uncheck();
  }

  async toggle(): Promise<void> {
    await this.root.click();
  }

  async isChecked(): Promise<boolean> {
    return this.root.isChecked();
  }
}
