import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

export type AlertTone = 'error' | 'warning' | 'info';

/** Helper for `Alert`, and for `ErrorAlert` (which renders an `Alert`). */
export class AlertHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async text(): Promise<string> {
    return (await this.root.textContent())?.trim() ?? '';
  }

  /** The tone, read from the `alert--<tone>` class. */
  async tone(): Promise<AlertTone | null> {
    const className = (await this.root.getAttribute('class')) ?? '';
    const match = /\balert--(error|warning|info)\b/.exec(className);
    return (match?.[1] as AlertTone | undefined) ?? null;
  }

  /** The ARIA role: `alert` for errors (announced at once), `status` for the rest. */
  async role(): Promise<string | null> {
    return this.root.getAttribute('role');
  }
}
