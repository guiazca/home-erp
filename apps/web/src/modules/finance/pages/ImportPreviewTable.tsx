import { type Account, type CardSummary, type Category, type PreviewRecord } from '../../../lib/api';
import { ImportCategoryForm, NEW_CATEGORY } from './ImportCategoryForm';
import { formatDate, formatMoney, isNegative } from '../../../lib/format';
import { CardLineChoice, RecordedCardPayment, type BankPaymentChoice, type CardChoice } from './CardLineChoice';
import { SeparateMovementDeclaration, type LineRefusals } from './separate-movement';
import { LinkedMovementChoice } from './LinkedMovementChoice';
import { reasonText } from '../../../lib/problem-text';
import { useTranslation } from 'react-i18next';
import type { Dispatch, SetStateAction } from 'react';
import { linkOffer } from './import-selection';
import type { Preview } from './import-selection';

const VERDICT: Record<PreviewRecord['verdict'], { label: string; className: string }> = {
  NEW: { label: 'verdict.new', className: 'badge--positive' },
  PROBABLE: { label: 'verdict.probable', className: 'badge--warning' },
  EXACT: { label: 'verdict.exact', className: 'badge--negative' },
};

const UNREADABLE = { label: 'verdict.error', className: 'badge--negative' };

type Setter<T> = Dispatch<SetStateAction<T>>;

/** The lines of the analysed file, with every choice the person makes about each one. The page holds the choices. */
export function ImportPreviewTable({
  preview,
  card,
  accounts,
  categories,
  leafCategories,
  accountCurrency,
  locale,
  selected,
  setSelected,
  heldCategory,
  setHeldCategory,
  declared,
  setDeclared,
  declaredRecorded,
  setDeclaredRecorded,
  cardChoices,
  setCardChoices,
  bankChoices,
  chooseBank,
  creatingFor,
  setCreatingFor,
  refusalOf,
}: {
  preview: Preview;
  card: CardSummary | undefined;
  accounts: Account[] | undefined;
  categories: Category[] | undefined;
  leafCategories: Category[];
  accountCurrency: string;
  locale: string;
  selected: Record<string, string>;
  setSelected: Setter<Record<string, string>>;
  heldCategory: Record<string, string>;
  setHeldCategory: Setter<Record<string, string>>;
  declared: Record<string, boolean>;
  setDeclared: Setter<Record<string, boolean>>;
  declaredRecorded: Record<string, boolean>;
  setDeclaredRecorded: Setter<Record<string, boolean>>;
  cardChoices: Record<string, CardChoice>;
  setCardChoices: Setter<Record<string, CardChoice>>;
  bankChoices: Record<string, BankPaymentChoice>;
  chooseBank: (recordId: string, next: BankPaymentChoice) => void;
  creatingFor: string | null;
  setCreatingFor: Setter<string | null>;
  refusalOf: (record: PreviewRecord) => LineRefusals | undefined;
}) {
  const { t } = useTranslation('imports');
  return (
    <section className="card">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('table.import')}</th>
              <th>{t('table.line')}</th>
              <th>{t('table.date')}</th>
              <th>{t('table.description')}</th>
              <th className="num">{t('table.amount')}</th>
              <th>{t('table.state')}</th>
              <th>{t('table.category')}</th>
            </tr>
          </thead>
          <tbody>
            {preview.records.map((record) => {
              const blocked = record.errors.length > 0;
              // A line that cannot be read is not a new movement.
              const verdict = blocked ? UNREADABLE : VERDICT[record.verdict];
              const checked = record.id in selected;
              const asksCard = Boolean(record.cardCredit && card);
              // Until it is said to be another movement, such a line takes no category.
              const offer = linkOffer(record);
              const asksBank = (Boolean(record.recordedCardPayment) || Boolean(offer)) && bankChoices[record.id] !== 'SEPARATE';

              return (
                <tr key={record.id}>
                  <td>
                    {asksCard || asksBank ? (
                      <span className="small muted">
                        {cardChoices[record.id]?.kind || bankChoices[record.id] === 'LINK' ? t('yes') : t('no')}
                      </span>
                    ) : (
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={blocked}
                        style={{ width: 'auto' }}
                        aria-label={t('ariaImportLine', { line: record.lineNumber })}
                        onChange={(e) => {
                          if (!e.target.checked && checked) {
                            setHeldCategory((current) => ({
                              ...current,
                              [record.id]: selected[record.id] ?? '',
                            }));
                          }
                          setSelected((current) => {
                            const next = { ...current };
                            if (e.target.checked) {
                              // Never a default category: only what the person chose
                              // before, or what a rule suggested.
                              next[record.id] = heldCategory[record.id] ?? record.suggestedCategoryId ?? '';
                            } else {
                              delete next[record.id];
                            }
                            return next;
                          });
                          if (!e.target.checked) {
                            setCreatingFor((current) => (current === record.id ? null : current));
                          }
                          setDeclared((current) => ({
                            ...current,
                            [record.id]: false,
                          }));
                          setDeclaredRecorded((current) => ({
                            ...current,
                            [record.id]: false,
                          }));
                        }}
                      />
                    )}
                  </td>
                  <td className="muted small">{record.lineNumber}</td>
                  <td className="muted">{record.date ? formatDate(record.date, locale) : '—'}</td>
                  <td>
                    {record.description ?? '—'}
                    {record.duplicateReason && <div className="small muted">{reasonText(record.duplicateReason)}</div>}
                    {record.verdict === 'PROBABLE' && !asksCard && !asksBank && (
                      <div className="small">
                        {t('page.probable.warning')} {!offer && !record.recordedCardPayment && <>{t('page.probable.noSuggestion')} </>}
                        {t('page.probable.leaveUnmarked')}
                      </div>
                    )}
                    {Object.values(refusalOf(record) ?? {}).map((message) => (
                      <div key={message} className="small">
                        {t('page.refusedLine')} {message}
                      </div>
                    ))}
                    {(record.declarationRequired || refusalOf(record)?.imported) && checked && !asksCard && !asksBank && (
                      <SeparateMovementDeclaration
                        kind="imported"
                        line={record.lineNumber}
                        checked={declared[record.id] ?? false}
                        onChange={(next) =>
                          setDeclared((current) => ({
                            ...current,
                            [record.id]: next,
                          }))
                        }
                      />
                    )}
                    {/* A recorded card payment in the preview has its own choice, which says the same. */}
                    {refusalOf(record)?.recorded && !record.recordedCardPayment && !offer && checked && !asksCard && (
                      <SeparateMovementDeclaration
                        kind="recorded"
                        line={record.lineNumber}
                        checked={declaredRecorded[record.id] ?? false}
                        onChange={(next) =>
                          setDeclaredRecorded((current) => ({
                            ...current,
                            [record.id]: next,
                          }))
                        }
                      />
                    )}
                    {record.errors.map((err, i) => (
                      <div key={i} className="small negative">
                        {reasonText(err)}
                      </div>
                    ))}
                  </td>
                  <td className={`num ${record.amount && isNegative(record.amount) ? 'negative' : 'positive'}`}>
                    {record.amount ? formatMoney(record.amount, record.currency ?? accountCurrency, locale) : '—'}
                  </td>
                  <td>
                    <span className={`badge ${verdict.className}`}>{t(verdict.label)}</span>
                  </td>
                  <td>
                    {record.recordedCardPayment && (
                      <RecordedCardPayment
                        line={record.lineNumber}
                        value={bankChoices[record.id] ?? ''}
                        onChange={(next) => chooseBank(record.id, next)}
                      />
                    )}
                    {offer && (
                      <LinkedMovementChoice
                        line={record.lineNumber}
                        candidate={offer}
                        locale={locale}
                        value={bankChoices[record.id] ?? ''}
                        onChange={(next) => chooseBank(record.id, next)}
                      />
                    )}
                    {asksCard ? (
                      <>
                        <CardLineChoice
                          record={record}
                          choice={cardChoices[record.id] ?? { kind: '' }}
                          onChange={(next) => {
                            // Another kind of line, or none: an open creation form no longer applies.
                            setCreatingFor((current) => (current === record.id ? null : current));
                            setCardChoices((current) => ({
                              ...current,
                              [record.id]: next,
                            }));
                          }}
                          onNewCategory={() => setCreatingFor(record.id)}
                          cardId={card!.id}
                          refusals={refusalOf(record)}
                          currency={card!.currency}
                          categories={leafCategories}
                          accounts={accounts ?? []}
                          locale={locale}
                        />
                        {creatingFor === record.id && (
                          <ImportCategoryForm
                            type="INCOME"
                            mains={(categories ?? []).filter((c) => !c.parentId && c.type === 'INCOME')}
                            onCreated={(created) => {
                              // Only a refund line that is still a refund takes it.
                              setCardChoices((current) => {
                                const choice = current[record.id];
                                if (choice?.kind !== 'REFUND') return current;
                                return { ...current, [record.id]: { ...choice, categoryId: created.id } };
                              });
                              setCreatingFor(null);
                            }}
                            onCancel={() => setCreatingFor(null)}
                          />
                        )}
                      </>
                    ) : asksBank ? null : (
                      <>
                        <select
                          value={selected[record.id] ?? heldCategory[record.id] ?? ''}
                          disabled={!checked}
                          aria-label={t('ariaCategoryLine', { line: record.lineNumber })}
                          onChange={(e) => {
                            if (e.target.value === NEW_CATEGORY) {
                              setCreatingFor(record.id);
                              return;
                            }
                            setSelected((current) => ({
                              ...current,
                              [record.id]: e.target.value,
                            }));
                          }}
                        >
                          <option value="">{t('choose')}</option>
                          {leafCategories
                            .filter((c) => c.type === (record.amount && isNegative(record.amount) ? 'EXPENSE' : 'INCOME'))
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.path}
                              </option>
                            ))}
                          <option value={NEW_CATEGORY}>{t('createCategory')}</option>
                        </select>
                        {creatingFor === record.id && (
                          <ImportCategoryForm
                            type={record.amount && isNegative(record.amount) ? 'EXPENSE' : 'INCOME'}
                            mains={(categories ?? []).filter(
                              (c) => !c.parentId && c.type === (record.amount && isNegative(record.amount) ? 'EXPENSE' : 'INCOME'),
                            )}
                            onCreated={(created) => {
                              // Selected in this line only; the other choices stay as they are.
                              setSelected((current) => ({
                                ...current,
                                [record.id]: created.id,
                              }));
                              setCreatingFor(null);
                            }}
                            onCancel={() => setCreatingFor(null)}
                          />
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
