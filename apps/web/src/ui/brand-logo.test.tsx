// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BrandLogo } from './BrandLogo';

describe('BrandLogo', () => {
  afterEach(cleanup);

  it('exposes the symbol as an accessible image named Home ERP', () => {
    render(<BrandLogo />);
    expect(screen.getByRole('img', { name: 'Home ERP' })).toBeTruthy();
  });

  it('keeps the symbol proportions for the requested height', () => {
    render(<BrandLogo size={43} />);
    const svg = screen.getByRole('img', { name: 'Home ERP' });
    expect(svg.getAttribute('height')).toBe('43');
    expect(Number(svg.getAttribute('width'))).toBeCloseTo((43 * 248) / 172, 5);
  });

  it('shows the wordmark only when asked', () => {
    const { rerender } = render(<BrandLogo />);
    expect(screen.queryByText('Home ERP')).toBeNull();
    rerender(<BrandLogo withWordmark />);
    expect(screen.getByText('Home ERP')).toBeTruthy();
  });
});
