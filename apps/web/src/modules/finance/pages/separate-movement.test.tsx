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
});
