import { createContext, createElement, useContext, type ReactNode } from 'react';
import type { Me } from './api';

/**
 * Whether the person may change data. It only decides what a screen offers: the server
 * refuses every change to a read-only member whatever the screen shows (ADR-0020).
 */
export const canWrite = (me: Pick<Me, 'readOnly'>): boolean => !me.readOnly;

// Fail-closed: a screen rendered outside the provider offers no write control.
const WriteContext = createContext<boolean>(false);

/** Gives every screen below it the same answer about writing (issue #152). */
export function PermissionProvider({ me, children }: { me: Pick<Me, 'readOnly'>; children: ReactNode }) {
  return createElement(WriteContext.Provider, { value: canWrite(me) }, children);
}

/** Whether the current person may offer write controls here. */
export function useCanWrite(): boolean {
  return useContext(WriteContext);
}
