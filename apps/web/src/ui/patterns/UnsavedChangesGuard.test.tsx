// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, Link, RouterProvider, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';

afterEach(() => {
  cleanup();
});

/** Synthetic form page with a link and a button that navigate away. */
function FormPage() {
  const [text, setText] = useState('');
  const navigate = useNavigate();
  const dirty = text !== '';
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <label>
        Descrição
        <input value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <Link to="/outra">Ir para outra página</Link>
      <button type="button" onClick={() => void navigate('/outra?aba=2')}>
        Ir com query
      </button>
      <button type="button" onClick={() => void navigate('/?aba=2')}>
        Mudar só a query
      </button>
    </>
  );
}

function renderAt() {
  const router = createMemoryRouter(
    [
      { path: '/', element: <FormPage /> },
      { path: '/outra', element: <p>Outra página</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('UnsavedChangesGuard (UI-022)', () => {
  it('asks before leaving with unsaved edits and stays when the user chooses to keep editing', () => {
    const router = renderAt();
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Café fictício' } });
    fireEvent.click(screen.getByText('Ir para outra página'));

    expect(screen.getByText('Sair sem guardar?')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');

    fireEvent.click(screen.getByText('Voltar'));
    expect(screen.queryByText('Sair sem guardar?')).toBeNull();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByLabelText<HTMLInputElement>('Descrição').value).toBe('Café fictício');
  });

  it('leaves and discards the edits when the user confirms', () => {
    const router = renderAt();
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'Café fictício' } });
    fireEvent.click(screen.getByText('Ir para outra página'));
    fireEvent.click(screen.getByText('Descartar alterações'));

    expect(router.state.location.pathname).toBe('/outra');
  });

  it('also protects navigation that only changes the query string', () => {
    const router = renderAt();
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'x' } });
    fireEvent.click(screen.getByText('Mudar só a query'));

    expect(screen.getByText('Sair sem guardar?')).toBeTruthy();
    expect(router.state.location.search).toBe('');
  });

  it('lets a query-only change through when there are no unsaved edits', () => {
    const router = renderAt();
    fireEvent.click(screen.getByText('Mudar só a query'));

    expect(screen.queryByText('Sair sem guardar?')).toBeNull();
    expect(router.state.location.search).toBe('?aba=2');
  });

  it('navigates without asking when there are no unsaved edits', () => {
    const router = renderAt();
    fireEvent.click(screen.getByText('Ir para outra página'));

    expect(screen.queryByText('Sair sem guardar?')).toBeNull();
    expect(router.state.location.pathname).toBe('/outra');
  });

  it('asks the browser to confirm closing or reloading only while there are unsaved edits', () => {
    renderAt();
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    expect(closing()).toBe(false);
    fireEvent.change(screen.getByLabelText('Descrição'), { target: { value: 'x' } });
    expect(closing()).toBe(true);
  });
});
