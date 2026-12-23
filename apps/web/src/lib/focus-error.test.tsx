// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFocusErrorAlert } from './focus-error';

const mounted: HTMLElement[] = [];

/** A form container holding the given markup, attached to the document so focus can move. */
function container(markup: string) {
  const el = document.createElement('div');
  el.innerHTML = markup;
  document.body.appendChild(el);
  mounted.push(el);
  return { current: el };
}

afterEach(() => {
  mounted.splice(0).forEach((el) => el.remove());
});

describe('useFocusErrorAlert (UI-013)', () => {
  it('moves focus to the error alert once a submit has failed', () => {
    const box = container('<button>Guardar</button><p role="alert">Não foi guardado.</p>');
    renderHook(() => useFocusErrorAlert(box, 'Não foi guardado.', false));

    const alert = box.current.querySelector<HTMLElement>('[role="alert"]')!;
    expect(document.activeElement).toBe(alert);
    expect(alert.tabIndex).toBe(-1);
  });

  it('does not steal focus while the request is still pending', () => {
    const box = container('<button>Guardar</button><p role="alert">Antigo</p>');
    renderHook(() => useFocusErrorAlert(box, 'Antigo', true));

    expect(document.activeElement).not.toBe(box.current.querySelector('[role="alert"]'));
  });

  it('does nothing when there is no message', () => {
    const box = container('<button>Guardar</button><p role="alert">Vazio</p>');
    renderHook(() => useFocusErrorAlert(box, null, false));

    expect(document.activeElement).not.toBe(box.current.querySelector('[role="alert"]'));
  });

  it('does nothing when the container has no alert, instead of failing', () => {
    const box = container('<button>Guardar</button>');
    expect(() => renderHook(() => useFocusErrorAlert(box, 'Erro', false))).not.toThrow();
    expect(document.activeElement).toBe(document.body);
  });

  it('focuses again when a new failure arrives after the request ends', () => {
    const box = container('<button>Guardar</button><p role="alert">Primeiro</p>');
    const { rerender } = renderHook(({ message, pending }) => useFocusErrorAlert(box, message, pending), {
      initialProps: { message: null as string | null, pending: true },
    });
    rerender({ message: 'Primeiro', pending: false });
    expect(document.activeElement).toBe(box.current.querySelector('[role="alert"]'));
  });
});
