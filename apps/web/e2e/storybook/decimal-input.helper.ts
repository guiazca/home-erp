import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `DecimalInput`. The test id is set on the `<input>`. */
export class DecimalInputHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async fill(text: string): Promise<void> {
    await this.root.fill(text);
  }

  async clear(): Promise<void> {
    await this.root.fill('');
  }

  /** The text typed, exactly as the field holds it. */
  async value(): Promise<string> {
    return this.root.inputValue();
  }

  /** True when the text cannot be read as an amount (`aria-invalid`). */
  async isInvalid(): Promise<boolean> {
    return (await this.root.getAttribute('aria-invalid')) === 'true';
  }

  /** The browser's own reason for blocking the form; empty when the text is valid. */
  async validationMessage(): Promise<string> {
    return this.root.evaluate((el) => (el as HTMLInputElement).validationMessage);
  }

  /**
   * The text of the elements that describe the field (its hint and the reading
   * note, such as «Lido como …» or the reason it cannot be read).
   */
  async description(): Promise<string> {
    const ids = ((await this.root.getAttribute('aria-describedby')) ?? '').split(' ').filter(Boolean);
    const texts = await Promise.all(ids.map((id) => this.page.locator(`[id="${id}"]`).textContent()));
    return texts
      .map((text) => text?.trim() ?? '')
      .filter(Boolean)
      .join(' ');
  }
}
