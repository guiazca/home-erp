import { useEffect, type RefObject } from 'react';

/**
 * For a form the person opened from a trigger: the focus moves to its title, and back to
 * the trigger when the form closes (closing it removes its focused button).
 */
export function useFocusAndRestore(heading: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const opener = document.activeElement as HTMLElement | null;
    heading.current?.focus();
    return () => opener?.focus?.();
  }, [heading, enabled]);
}
