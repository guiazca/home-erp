import type { Locator, Page } from '@playwright/test';
import { DecimalInputHelper } from './decimal-input.helper';

/**
 * Helper for `MoneyField`. It renders a `DecimalInput` with the amount rule, so
 * it has the same API; the class exists so tests name the field they drive.
 */
export class MoneyFieldHelper extends DecimalInputHelper {
  constructor(page: Page, target: Locator) {
    super(page, target);
  }
}
