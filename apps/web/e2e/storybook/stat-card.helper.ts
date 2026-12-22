import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

export type StatTone = 'positive' | 'negative';

/** Helper for `StatCard`. The test id is set on the card. */
export class StatCardHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async label(): Promise<string> {
    return (await this.root.locator('.stat__label').textContent())?.trim() ?? '';
  }

  async value(): Promise<string> {
    return (await this.root.locator('.stat__value').textContent())?.trim() ?? '';
  }

  /** The hint under the value, or null when the card has none. */
  async hint(): Promise<string | null> {
    const hint = this.root.locator('.stat__hint');
    if ((await hint.count()) === 0) return null;
    return (await hint.textContent())?.trim() ?? null;
  }

  /** The tone of the value, or null for a neutral card. */
  async tone(): Promise<StatTone | null> {
    const className = (await this.root.locator('.stat__value').getAttribute('class')) ?? '';
    const match = /\b(positive|negative)\b/.exec(className);
    return (match?.[1] as StatTone | undefined) ?? null;
  }
}
