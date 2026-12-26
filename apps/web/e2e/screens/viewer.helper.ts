import { expect, type Browser, type Page } from '@playwright/test';

// A real read-only member (VIEWER, ADR-0020 and ADR-0035), with no mocks: the server decides
// what the viewer may write. Synthetic data only.
//
// The first call in a database creates the viewer: the owner invites it through the API and
// the viewer registers with the invite token. Later calls only log in, so each test can ask
// for the viewer without repeating the invitation.

export type ViewerAccount = {
  email: string;
  password: string;
  displayName: string;
};

const BASE_URL = process.env.APP_URL ?? `http://127.0.0.1:${process.env.WEB_PORT ?? 5273}`;

/** Creates a VIEWER invite through the owner's session and returns the token. */
async function inviteViewer(owner: Page, email: string): Promise<string> {
  const response = await owner.request.post('/api/v1/invites', {
    data: { email, role: 'VIEWER' },
  });
  expect(response.ok(), `invite refused: HTTP ${response.status()}`).toBeTruthy();
  return ((await response.json()) as { token: string }).token;
}

/**
 * Returns a page logged in as the viewer, in its own browser context.
 * Creates the viewer through the owner's invite when it does not exist yet.
 */
export async function viewerPage(owner: Page, browser: Browser, viewer: ViewerAccount): Promise<Page> {
  const context = await browser.newContext({ baseURL: BASE_URL });
  const page = await context.newPage();

  const login = await page.request.post('/api/v1/auth/login', {
    data: { email: viewer.email, password: viewer.password },
  });
  if (!login.ok()) {
    // Only a wrong password or a missing user means the viewer must be invited. Any other answer
    // (rate limit, server error) is reported as it is, not hidden behind a new invitation.
    expect(login.status(), `login do leitor recusado: HTTP ${login.status()}`).toBe(401);
    const token = await inviteViewer(owner, viewer.email);
    const registered = await page.request.post('/api/v1/auth/register', {
      data: { ...viewer, inviteToken: token },
    });
    expect(registered.ok(), `viewer registration refused: HTTP ${registered.status()}`).toBeTruthy();
  }

  await page.goto('/');
  return page;
}
