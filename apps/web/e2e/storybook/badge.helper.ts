import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

export type BadgeTone = 'neutral' | 'positive' | 'negative' | 'warning' | 'info';

/** Helper for `Badge`. The test id is set on the status `<span>`. */
export class BadgeHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  async text(): Promise<string> {
    return (await this.root.textContent())?.trim() ?? '';
  }

  /** The tone, read from the `badge--<tone>` class the component renders. */
  async tone(): Promise<BadgeTone | null> {
    const className = (await this.root.getAttribute('class')) ?? '';
    const match = /\bbadge--(neutral|positive|negative|warning|info)\b/.exec(className);
    return (match?.[1] as BadgeTone | undefined) ?? null;
  }
}
