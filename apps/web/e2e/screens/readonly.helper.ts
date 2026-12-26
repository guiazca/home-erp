import type { Page } from '@playwright/test';

// Makes the screen behave as a read-only member: only the readOnly flag of the real /auth/me
// answer changes. The server is not stubbed, so it still decides what a write may do (ADR-0020):
// a test that needs that proof sends the write through a real viewer session (see viewer.helper.ts).

/** Sets readOnly in the answer of /auth/me for the rest of this page. Call it before the page loads. */
export async function stubReadOnlyMe(page: Page): Promise<void> {
  await page.route('**/api/v1/auth/me', async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, readOnly: true } });
  });
}
