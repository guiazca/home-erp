// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SeparateMovementDeclaration } from './separate-movement';

afterEach(() => cleanup());

describe('SeparateMovementDeclaration accessible name (WEB-12-01)', () => {
  it('the checkbox name contains the text the person sees (WCAG 2.5.3)', () => {
    const onChange = vi.fn();
    render(<SeparateMovementDeclaration kind="imported" line={3} checked={false} onChange={onChange} />);

    const box = screen.getByRole('checkbox', {
      name: /Declaro que esta linha repete uma já importada e é outro movimento\./,
    });
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('reads the whole sentence, with the note that the declaration is kept, from one catalog key', () => {
    render(<SeparateMovementDeclaration kind="recorded" line={7} checked={false} onChange={() => undefined} />);

    expect(
      screen.getByRole('checkbox', {
        name: 'Linha 7: Declaro que não é o pagamento, a despesa ou outro movimento já registado com este valor. A declaração fica registada.',
      }),
    ).toBeTruthy();
  });
});
