import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `DateField`. The value is the ISO day (YYYY-MM-DD), or '' when empty. */
export class DateFieldHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  /** Fills the day with an ISO date, for example `2026-01-15`. */
  async fill(isoDay: string): Promise<void> {
    await this.root.fill(isoDay);
  }

  async clear(): Promise<void> {
    await this.root.fill('');
  }

  async value(): Promise<string> {
    return this.root.inputValue();
  }
}
