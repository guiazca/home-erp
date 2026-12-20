import type { Page } from '@playwright/test';
import { StorybookComponent } from './storybook-component';

/** Helper for `SelectField`. The test id is set on the `<select>`. */
export class SelectFieldHelper extends StorybookComponent {
  constructor(page: Page, testId: string) {
    super(page, testId);
  }

  /** Chooses an option by its value attribute. */
  async selectOption(value: string): Promise<void> {
    await this.root.selectOption(value);
  }

  async value(): Promise<string> {
    return this.root.inputValue();
  }
}
