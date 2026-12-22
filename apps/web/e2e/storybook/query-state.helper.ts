import type { Page } from '@playwright/test';
import { StorybookComponent, type ComponentTarget } from './storybook-component';

/**
 * Helper for `QueryState`: loading, error and data for one query. The story
 * wraps it in an element with the test id, because the component renders none.
 */
export class QueryStateHelper extends StorybookComponent {
  constructor(page: Page, target: ComponentTarget) {
    super(page, target);
  }

  /** Everything the state shows, as text. */
  async text(): Promise<string> {
    return (await this.root.textContent())?.trim() ?? '';
  }

  /** True while the loading line is shown. */
  async isLoading(): Promise<boolean> {
    return this.root.getByRole('status').filter({ hasText: 'A carregar' }).isVisible();
  }

  /** The error message, or null when no error is shown. */
  async errorText(): Promise<string | null> {
    const alert = this.root.getByRole('alert');
    if ((await alert.count()) === 0) return null;
    return (await alert.textContent())?.trim() ?? null;
  }

  /** True when cached data is shown next to a failed refresh. */
  async isStale(): Promise<boolean> {
    return this.root.getByRole('status').filter({ hasText: 'desatualizados' }).isVisible();
  }
}
