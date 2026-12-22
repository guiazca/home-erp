import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/** Helper for `EmptyState`. The test id is set on the card. */
export class EmptyStateHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  /** The main line of the empty state. */
  async title(): Promise<string> {
    return (await this.root.locator('p').first().textContent())?.trim() ?? '';
  }

  /** The explanation under the title, or null when there is none. */
  async description(): Promise<string | null> {
    const text = await this.root.locator('p.small').textContent();
    return text?.trim() ?? null;
  }
}
