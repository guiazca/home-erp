/**
 * Installing the web app from the browser. Chromium offers it with `beforeinstallprompt`,
 * once per page load and possibly before React draws anything, so the offer is kept here
 * until a button uses it. Safari has no such event: there the person uses the Share menu.
 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

let offer: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setOffer(next: InstallPromptEvent | null) {
  offer = next;
  for (const listener of listeners) listener();
}

/** Starts keeping the offers of the browser. Returns the function that stops it. */
export function listenForInstallPrompt(): () => void {
  const onOffer = (event: Event) => {
    // The app offers the installation on its own screen, not in a banner over the content.
    event.preventDefault();
    setOffer(event as InstallPromptEvent);
  };
  const onInstalled = () => setOffer(null);
  window.addEventListener('beforeinstallprompt', onOffer);
  window.addEventListener('appinstalled', onInstalled);
  return () => {
    window.removeEventListener('beforeinstallprompt', onOffer);
    window.removeEventListener('appinstalled', onInstalled);
    offer = null;
  };
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function canInstall(): boolean {
  return offer !== null;
}

/** Opens the installation dialog of the browser. An offer works only once, so it is spent first. */
export async function promptInstall(): Promise<void> {
  const current = offer;
  if (!current) return;
  setOffer(null);
  await current.prompt();
}

/** Whether this window is the installed app (`navigator.standalone` is the iPhone's own flag). */
export function isInstalled(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || (window.matchMedia?.('(display-mode: standalone)').matches ?? false);
}
