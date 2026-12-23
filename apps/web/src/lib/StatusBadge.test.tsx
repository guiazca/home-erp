// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { StatusBadge } from './StatusBadge';

afterEach(() => {
  cleanup();
});

describe('StatusBadge: a closed record says so, and an active one shows nothing', () => {
  it('shows nothing for an active record', () => {
    const { container } = render(<StatusBadge status="ACTIVE" />);
    expect(container.firstChild).toBeNull();
  });

  it('says «Arquivado» or «Arquivada» to match the gender of the record', () => {
    render(<StatusBadge status="ARCHIVED" masculine />);
    expect(screen.getByText('Arquivado')).toBeTruthy();
    cleanup();

    render(<StatusBadge status="ARCHIVED" />);
    expect(screen.getByText('Arquivada')).toBeTruthy();
  });

  it('says «Encerrado» or «Encerrada» for any other closed status', () => {
    render(<StatusBadge status="ENDED" masculine />);
    expect(screen.getByText('Encerrado')).toBeTruthy();
    cleanup();

    render(<StatusBadge status="ENDED" />);
    expect(screen.getByText('Encerrada')).toBeTruthy();
  });

  it('explains what closed means in its tooltip', () => {
    render(<StatusBadge status="ENDED" />);
    expect(screen.getByText('Encerrada').getAttribute('title')).toBe('Não aceita novos movimentos; o histórico mantém-se');
  });
});
