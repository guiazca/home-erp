import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `FormCard`. The test id is set on the `<form>`. */
export class FormCardHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async title(): Promise<string> {
    return (await this.root.locator('h2').textContent())?.trim() ?? '';
  }

  /** Sends the form with its submit button. */
  async submit(): Promise<void> {
    await this.root.locator('button[type="submit"]').click();
  }

  async cancel(): Promise<void> {
    await this.root.getByRole('button', { name: 'Cancelar' }).click();
  }

  /** True while the form is being saved: the submit button is busy. */
  async isPending(): Promise<boolean> {
    return (await this.root.locator('button[type="submit"]').getAttribute('aria-busy')) === 'true';
  }

  /** The error message shown in the form, or null when there is none. */
  async errorText(): Promise<string | null> {
    const alert = this.root.getByRole('alert');
    if ((await alert.count()) === 0) return null;
    return (await alert.textContent())?.trim() ?? null;
  }
}
