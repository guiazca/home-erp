// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { AnnualReportPage } from './AnnualReportPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AnnualReportPage year field (UI-017)', () => {
  it('lets the user type a year digit by digit', () => {
    mockApi({});
    renderWithClient(<AnnualReportPage me={ME} />);
    const input = screen.getByLabelText<HTMLInputElement>('Ano');

    // Clearing and typing "2027" one digit at a time passes through values below 2000.
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: '2' } });
    expect(input.value).toBe('2');
    fireEvent.change(input, { target: { value: '20' } });
    fireEvent.change(input, { target: { value: '202' } });
    expect(input.value).toBe('202');
    fireEvent.change(input, { target: { value: '2027' } });
    expect(input.value).toBe('2027');
  });
});
