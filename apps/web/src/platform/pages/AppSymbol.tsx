import type { ReactNode } from 'react';

/** One line drawing per application, in the text colour of where it is used. */
const SYMBOLS: Record<string, ReactNode> = {
  // A banknote.
  finance: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6.5 9.5v5M17.5 9.5v5" />
    </>
  ),
  // An envelope.
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 7.5 12 13l8.5-5.5" />
    </>
  ),
  // A price tag.
  'price-tracking': (
    <>
      <path d="M3 11.5V4h7.5L21 14.5 14.5 21 3 11.5Z" />
      <circle cx="7.5" cy="8.5" r="1.25" />
    </>
  ),
  // An arrow into a tray.
  'video-downloads': (
    <>
      <path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4 16.5V20h16v-3.5" />
    </>
  ),
  // A list with the first line ticked.
  'family-tasks': (
    <>
      <path d="M3.5 6.5 5 8l3-3.5M11.5 6.5h9" />
      <path d="M11.5 12.5h9M11.5 18.5h9" />
      <circle cx="5.5" cy="12.5" r="1.25" />
      <circle cx="5.5" cy="18.5" r="1.25" />
    </>
  ),
  // A shield with a tick.
  warranties: (
    <>
      <path d="M12 3 5 5.5V11c0 4.5 2.9 8 7 10 4.1-2 7-5.5 7-10V5.5L12 3Z" />
      <path d="m9 11.5 2.25 2.25L15.25 9.5" />
    </>
  ),
  // A game controller.
  'game-deals': (
    <>
      <rect x="2.5" y="7.5" width="19" height="10" rx="5" />
      <path d="M7.5 10.5v4M5.5 12.5h4" />
      <circle cx="15.5" cy="11.5" r="0.75" />
      <circle cx="17.5" cy="13.5" r="0.75" />
    </>
  ),
};

/** Four squares: an application that has no drawing of its own yet. */
const FALLBACK = (
  <>
    <rect x="4" y="4" width="6.5" height="6.5" rx="1" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="1" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="1" />
    <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" />
  </>
);

/** The symbol of an application. Decorative: the name next to it says what it is. */
export function AppSymbol({ app }: { app: string }) {
  return (
    <svg
      className="app-symbol"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      data-app={app in SYMBOLS ? app : 'fallback'}
    >
      {SYMBOLS[app] ?? FALLBACK}
    </svg>
  );
}
