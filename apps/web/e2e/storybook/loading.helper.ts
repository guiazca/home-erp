import type { Page } from '@playwright/test';
import { StorybookComponent } from './storybook-component';

/** Helper for `Loading`. The test id is set on the status `<div>`. */
export class LoadingHelper extends StorybookComponent {
  constructor(page: Page, testId: string) {
    super(page, testId);
  }

  async text(): Promise<string> {
    return (await this.root.textContent())?.trim() ?? '';
  }

  /** True when the state is announced to screen readers (`role="status"`). */
  async isAnnounced(): Promise<boolean> {
    return (await this.root.getAttribute('role')) === 'status';
  }
}
