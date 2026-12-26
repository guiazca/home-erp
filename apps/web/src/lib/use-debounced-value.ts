import { useEffect, useState } from 'react';

/**
 * `value`, once it has stopped changing for `delayMs`. A search box passes its text through this,
 * so one request is made per pause in typing and not one per key (WEB-08-18).
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
