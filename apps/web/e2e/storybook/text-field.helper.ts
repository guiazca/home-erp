import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `TextField`. The test id is set on the `<input>`. */
export class TextFieldHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async fill(value: string): Promise<void> {
    await this.root.fill(value);
  }

  async clear(): Promise<void> {
    await this.root.clear();
  }

  async value(): Promise<string> {
    return this.root.inputValue();
  }

  /** True when the field is marked invalid (`aria-invalid`). */
  async isInvalid(): Promise<boolean> {
    return (await this.root.getAttribute('aria-invalid')) === 'true';
  }
}
