// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BenefitImportConfirmation } from './BenefitImportConfirmation';
import type { Preview, PreviewRecord, Choice } from './benefit-import-model';
import type { BenefitCard, BenefitMovement } from '../../../lib/benefits';
import type { Category } from '../../../lib/api';
import type { LineRefusals } from './separate-movement';

afterEach(() => {
  cleanup();
});

// Dados sintéticos: estabelecimentos, cartões e valores inventados.
const record = (overrides: Partial<PreviewRecord> & { id: string; lineNumber: number }): PreviewRecord => ({
  date: '2026-11-03',
  amount: '-25.00',
  description: 'Estabelecimento fictício',
  verdict: 'NEW',
  duplicateReason: null,
  errors: [],
  suggestedCategoryId: null,
  ...overrides,
});

const RECORDS = {
  expense: record({ id: 'r1', lineNumber: 1 }),
  topUp: record({ id: 'r2', lineNumber: 2, amount: '50.00', description: 'Carregamento fictício' }),
  repeated: record({ id: 'r3', lineNumber: 3, verdict: 'EXACT', amount: '-10.00', description: 'Repetida fictícia' }),
  probable: record({ id: 'r4', lineNumber: 4, verdict: 'PROBABLE', amount: '-7.00', description: 'Compra provável fictícia' }),
  noAmount: record({ id: 'r5', lineNumber: 5, amount: null, date: null, description: 'Sem valor fictício' }),
};

const CHOICE: Choice = {
  include: true,
  categoryId: '',
  benefitKind: '',
  reversalOfTransactionId: '',
  separateMovement: false,
  notRecordedMovement: false,
};

const CATEGORY = { id: 'c1', name: 'Alimentação', type: 'EXPENSE', parentId: 'p', path: 'Casa / Alimentação' } as Category;
const CARD = { id: 'card1', currency: 'BRL' } as unknown as BenefitCard;
const MOVEMENT = { transactionId: 'm1', date: '2026-10-01', description: 'Compra fictícia' } as unknown as BenefitMovement;

type Overrides = Partial<Parameters<typeof BenefitImportConfirmation>[0]>;

const renderStep = (overrides: Overrides = {}, records: PreviewRecord[] = Object.values(RECORDS)) => {
  const props = {
    preview: { batchId: 'b1', records, warnings: [], physicalLines: 5, skippedLines: 0 } as unknown as Preview,
    card: CARD,
    locale: 'pt-PT',
    categoriesStale: false,
    choices: {} as Record<string, Choice>,
    refusalOf: (): LineRefusals | undefined => undefined,
    update: vi.fn(),
    decide: vi.fn(),
    expenseCategories: [CATEGORY],
    reversible: [] as BenefitMovement[],
    selected: [] as PreviewRecord[],
    undeclared: [] as PreviewRecord[],
    ready: () => true,
    confirmError: null,
    confirmUncertain: false,
    confirmPending: false,
    confirmProgress: null,
    onConfirm: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<BenefitImportConfirmation {...props} />);
  return props;
};

describe('BenefitImportConfirmation: the lines of the statement', () => {
  it('shows each preview warning as its reason text, or its code when the catalog has no text', () => {
    renderStep(
      {
        preview: {
          batchId: 'b1',
          records: [],
          warnings: [{ code: 'WARN_FICTICIO' }],
          physicalLines: 0,
          skippedLines: 0,
        } as unknown as Preview,
      },
      [],
    );

    expect(screen.getByText('WARN_FICTICIO')).toBeTruthy();
  });

  it('unticking a line takes its declarations back', () => {
    const update = vi.fn();
    renderStep({ update, choices: { r4: { ...CHOICE, separateMovement: true } } }, [RECORDS.probable]);

    fireEvent.click(screen.getByRole('checkbox', { name: /Compra provável fictícia/ }));

    expect(update).toHaveBeenCalledWith('r4', { include: false, separateMovement: false, notRecordedMovement: false });
  });

  it('ticking the repeated-movement box on an already imported line includes it and declares it separate', () => {
    const update = vi.fn();
    renderStep({ update, choices: { r3: { ...CHOICE, include: false } } }, [RECORDS.repeated]);

    fireEvent.click(screen.getByLabelText('Repete uma linha já importada e é outro movimento'));

    expect(update).toHaveBeenCalledWith('r3', { include: true, separateMovement: true });
  });

  it('unticking the repeated-movement box clears its declarations', () => {
    const update = vi.fn();
    renderStep({ update, choices: { r3: { ...CHOICE, separateMovement: true } } }, [RECORDS.repeated]);

    fireEvent.click(screen.getByLabelText('Repete uma linha já importada e é outro movimento'));

    expect(update).toHaveBeenCalledWith('r3', { include: false, separateMovement: false, notRecordedMovement: false });
  });

  it('shows the refused-before message and asks for the imported-line declaration', () => {
    const update = vi.fn();
    renderStep(
      {
        update,
        choices: { r4: { ...CHOICE } },
        refusalOf: (r) => (r.id === 'r4' ? { imported: 'Linha já importada fictícia' } : undefined),
      },
      [RECORDS.probable],
    );

    expect(screen.getByText('A confirmação anterior recusou esta linha: Linha já importada fictícia')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('checkbox', { name: /Linha 4: Declaro que esta linha repete uma já importada e é outro movimento\./ }),
    );

    expect(update).toHaveBeenCalledWith('r4', { separateMovement: true });
  });

  it('asks for the recorded-movement declaration when the server refused a line already recorded', () => {
    const update = vi.fn();
    renderStep(
      {
        update,
        choices: { r1: { ...CHOICE } },
        refusalOf: (r) => (r.id === 'r1' ? { recorded: 'Movimento já registado fictício' } : undefined),
      },
      [RECORDS.expense],
    );

    fireEvent.click(
      screen.getByRole('checkbox', { name: /Linha 1: Declaro que não é o pagamento, a despesa ou outro movimento já registado/ }),
    );

    expect(update).toHaveBeenCalledWith('r1', { notRecordedMovement: true });
  });

  it('shows no value for a line without an amount, and that line cannot be ticked', () => {
    renderStep({}, [RECORDS.noAmount]);

    expect(screen.getByRole('checkbox', { name: /Sem valor fictício/ })).toHaveProperty('disabled', true);
    expect(screen.getAllByRole('cell').some((cell) => cell.textContent === '—')).toBe(true);
  });
});

describe('BenefitImportConfirmation: what each line becomes', () => {
  it('an expense line is chosen as a category, and the choice is recorded', () => {
    const decide = vi.fn();
    renderStep({ decide }, [RECORDS.expense]);

    fireEvent.change(screen.getByRole('combobox', { name: 'Categoria da linha 1' }), { target: { value: 'c1' } });

    expect(decide).toHaveBeenCalledWith(RECORDS.expense, { categoryId: 'c1' }, true);
  });

  it('a credit line is a top-up or a reversal', () => {
    const decide = vi.fn();
    renderStep({ decide }, [RECORDS.topUp]);

    fireEvent.change(screen.getByRole('combobox', { name: 'Tipo da linha 2' }), { target: { value: 'REVERSAL' } });

    expect(decide).toHaveBeenCalledWith(RECORDS.topUp, { benefitKind: 'REVERSAL' }, true);
  });

  it('a reversal asks which purchase it reverses', () => {
    const update = vi.fn();
    renderStep({ update, reversible: [MOVEMENT], choices: { r2: { ...CHOICE, benefitKind: 'REVERSAL' } } }, [RECORDS.topUp]);

    fireEvent.change(screen.getByRole('combobox', { name: 'Compra estornada na linha 2' }), { target: { value: 'm1' } });

    expect(update).toHaveBeenCalledWith('r2', { reversalOfTransactionId: 'm1' });
  });
});

describe('BenefitImportConfirmation: when the import may go ahead', () => {
  it('names the lines that still lack a declaration and blocks the import', () => {
    renderStep({ selected: [RECORDS.expense], undeclared: [RECORDS.repeated] }, [RECORDS.expense, RECORDS.repeated]);

    expect(screen.getByRole('status').textContent).toBe('Falta a declaração de outro movimento na linha 3.');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Importar 1 linha(s)' }).disabled).toBe(true);
  });

  it('imports the selected lines when nothing is missing', () => {
    const onConfirm = vi.fn();
    renderStep({ selected: [RECORDS.expense], onConfirm }, [RECORDS.expense]);

    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 linha(s)' }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
