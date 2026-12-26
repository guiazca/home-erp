/**
 * Gives the focus back to what opened a dialog. When the action removed it (a voided record
 * takes its button with it, at once or on the next refetch) the focus goes to the page content
 * instead of being lost on the document body.
 */
export function restoreFocus(opener: HTMLElement | null) {
  if (!opener) return;
  const toContent = () => {
    const main = document.querySelector('main');
    if (!main) return;
    if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
    main.focus();
  };
  if (!opener.isConnected) return toContent();
  opener.focus();

  const observer = new MutationObserver(() => {
    if (opener.isConnected) return;
    observer.disconnect();
    if (document.activeElement === document.body) toContent();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  // Once the person moves on, the removal of that element no longer concerns the focus.
  opener.addEventListener('blur', () => opener.isConnected && observer.disconnect(), { once: true });
}
