// @vitest-environment jsdom
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ImportDetectedStep, ImportUploadStep } from './ImportFileSteps';
import type { Account } from '../../../lib/api';

const account = (id: string, currency: string): Account =>
  ({ id, name: `Conta ${id}`, kind: 'ASSET', type: 'CHECKING', currency, status: 'ACTIVE' }) as unknown as Account;

const baseProps = {
  headingRef: createRef<HTMLHeadingElement>(),
  bank: 'Banco Ficticio',
  filename: 'extrato.csv',
  accountId: 'a1',
  onAccountChange: vi.fn(),
  accounts: [account('a1', 'EUR')],
  encoding: undefined,
  pending: false,
  onSubmit: vi.fn(),
};

afterEach(() => {
  cleanup();
});

describe('ImportDetectedStep: the destination account and its warnings', () => {
  it('warns about a Brazilian layout when the chosen account is not in BRL', () => {
    render(<ImportDetectedStep {...baseProps} />);

    expect(screen.getByText(/Este extrato está em BRL e a conta escolhida não/)).toBeTruthy();
  });

  it('does not warn when the chosen account is in BRL', () => {
    render(<ImportDetectedStep {...baseProps} accounts={[account('a1', 'BRL')]} />);

    expect(screen.queryByText(/Este extrato está em BRL/)).toBeNull();
  });

  it('does not check the currency for OFX or PDF layouts (brazilian is false)', () => {
    render(<ImportDetectedStep {...baseProps} brazilian={false} />);

    expect(screen.queryByText(/Este extrato está em BRL/)).toBeNull();
  });

  it('does not warn about BRL before an account is chosen (WEB-06-19)', () => {
    render(<ImportDetectedStep {...baseProps} accountId="" />);

    expect(screen.queryByText(/Este extrato está em BRL/)).toBeNull();
  });

  it('does not warn about BRL while the accounts are still loading (WEB-06-19)', () => {
    render(<ImportDetectedStep {...baseProps} accounts={undefined} />);

    expect(screen.queryByText(/Este extrato está em BRL/)).toBeNull();
  });

  it('shows no accounts and disables the button when no account is chosen yet', () => {
    render(<ImportDetectedStep {...baseProps} accounts={undefined} accountId="" />);

    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Analisar ficheiro' }).disabled).toBe(true);
  });

  it('shows no encoding warning for a file that is not Windows-1252', () => {
    render(<ImportDetectedStep {...baseProps} brazilian={false} encoding="utf-8" />);

    expect(screen.queryByText(/Este ficheiro não é UTF-8/)).toBeNull();
  });

  it('submits the form once the account is chosen and nothing is pending', () => {
    const onSubmit = vi.fn();
    render(<ImportDetectedStep {...baseProps} brazilian={false} onSubmit={onSubmit} />);

    fireEvent.submit(screen.getByRole('button', { name: 'Analisar ficheiro' }).closest('form')!);

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('ImportDetectedStep: the encoding and the analysis state', () => {
  it('warns when the file was read as Windows-1252', () => {
    render(<ImportDetectedStep {...baseProps} brazilian={false} encoding="windows-1252" />);

    expect(screen.getByText(/Este ficheiro não é UTF-8/)).toBeTruthy();
  });

  it('shows the analysing label and disables the button while the analysis is pending', () => {
    render(<ImportDetectedStep {...baseProps} brazilian={false} pending />);

    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'A analisar…' });
    expect(button.disabled).toBe(true);
  });
});

describe('ImportUploadStep: the file is only offered once an account is chosen', () => {
  const uploadProps = (accountId: string, onFile = vi.fn()) => ({
    headingRef: createRef<HTMLHeadingElement>(),
    accountId,
    onAccountChange: vi.fn(),
    accounts: [account('a1', 'EUR')],
    fileInput: createRef<HTMLInputElement>(),
    onFile,
  });

  it('keeps the file input disabled until an account is chosen', () => {
    const { rerender } = render(<ImportUploadStep {...uploadProps('')} />);
    expect(screen.getByLabelText<HTMLInputElement>(/ficheiro/i).disabled).toBe(true);

    rerender(<ImportUploadStep {...uploadProps('a1')} />);
    expect(screen.getByLabelText<HTMLInputElement>(/ficheiro/i).disabled).toBe(false);
  });

  it('passes on the chosen file, and ignores a change that carries no file', () => {
    const onFile = vi.fn();
    render(<ImportUploadStep {...uploadProps('a1', onFile)} />);
    const input = screen.getByLabelText<HTMLInputElement>(/ficheiro/i);

    fireEvent.change(input, { target: { files: [] } });
    expect(onFile).not.toHaveBeenCalled();

    const file = new File(['data;valor\n'], 'extrato.csv');
    fireEvent.change(input, { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });
});
