import { useEffect, type RefObject } from 'react';

/**
 * Moves focus to the error alert inside `container` once a submit has failed. Without this the
 * keyboard user stays on the submit button and the message is only seen by the eye (UI-013).
 * Runs when the message changes or the request stops, so it does not steal focus while typing.
 */
export function useFocusErrorAlert(container: RefObject<HTMLElement | null>, message: string | null, pending: boolean) {
  useEffect(() => {
    if (pending || !message) return;
    const alert = container.current?.querySelector<HTMLElement>('[role="alert"]');
    if (!alert) return;
    alert.tabIndex = -1;
    alert.focus();
  }, [container, message, pending]);
}
