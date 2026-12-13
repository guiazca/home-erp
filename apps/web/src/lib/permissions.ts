import type { Me } from './api';

/**
 * Whether the person may change data. It only decides what a screen offers: the server
 * refuses every change to a read-only member whatever the screen shows (ADR-0020).
 */
export const canWrite = (me: Pick<Me, 'readOnly'>): boolean => !me.readOnly;
