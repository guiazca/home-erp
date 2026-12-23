// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCursorPaging } from './use-cursor-paging';

describe('useCursorPaging (DE-12, #173)', () => {
  it('starts on the first page, with no cursor', () => {
    const { result } = renderHook(() => useCursorPaging('conta=a1'));
    expect(result.current.cursor).toBeNull();
  });

  it('keeps the cursor of the page the person moved to, for the same filters', () => {
    const { result, rerender } = renderHook(({ key }) => useCursorPaging(key), { initialProps: { key: 'conta=a1' } });
    act(() => result.current.goTo('cursor-2'));
    expect(result.current.cursor).toBe('cursor-2');

    rerender({ key: 'conta=a1' });
    expect(result.current.cursor).toBe('cursor-2');
  });

  it('drops the cursor the moment the filters change, so an old page is never requested with new filters', () => {
    const { result, rerender } = renderHook(({ key }) => useCursorPaging(key), { initialProps: { key: 'conta=a1' } });
    act(() => result.current.goTo('cursor-2'));

    rerender({ key: 'conta=a2' });
    expect(result.current.cursor).toBeNull();
  });

  it('goes back to the first page with reset, and accepts an explicit null', () => {
    const { result } = renderHook(() => useCursorPaging('x'));
    act(() => result.current.goTo('cursor-3'));
    act(() => result.current.reset());
    expect(result.current.cursor).toBeNull();

    act(() => result.current.goTo('cursor-4'));
    act(() => result.current.goTo(null));
    expect(result.current.cursor).toBeNull();
  });
});
