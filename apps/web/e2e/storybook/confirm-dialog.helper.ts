import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `ConfirmDialog`. The test id is set on the native `<dialog>`. */
export class ConfirmDialogHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async title(): Promise<string> {
    return (await this.root.locator('h2').textContent())?.trim() ?? '';
  }

  /** Writes the reason, when the dialog asks for one. */
  async fillReason(reason: string): Promise<void> {
    await this.root.getByRole('textbox').fill(reason);
  }

  async reason(): Promise<string> {
    return this.root.getByRole('textbox').inputValue();
  }

  /** Confirms with the confirmation button. */
  async confirm(): Promise<void> {
    await this.root.locator('button[type="submit"]').click();
  }

  /** Cancels with «Voltar». */
  async cancel(): Promise<void> {
    await this.root.getByRole('button', { name: 'Voltar' }).click();
  }

  /** Cancels with Escape, as the keyboard does. */
  async pressEscape(): Promise<void> {
    await this.page.keyboard.press('Escape');
  }

  /** True while the confirmation is being sent: the button is busy. */
  async isPending(): Promise<boolean> {
    return (await this.root.locator('button[type="submit"]').getAttribute('aria-busy')) === 'true';
  }
}
