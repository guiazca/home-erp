import { useEffect, useState, type RefObject } from 'react';

/**
 * For a form the person opens from a trigger (UI-013): moves the focus to `target` when the
 * form mounts, and back to the element focused before it mounted when the form unmounts.
 *
 * The opener is read during the first render, not in the effect: the click that opens the
 * form may remove its trigger from the page (the trigger is replaced by the form), and by the
 * time an effect runs the removed element no longer has the focus.
 */
export function useFocusOnOpen(target: RefObject<HTMLElement | null>): void {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    target.current?.focus();
    return () => opener?.focus?.();
  }, [opener, target]);
}
