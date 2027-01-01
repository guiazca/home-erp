import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Category, type CardSummary, type Me } from '../../../lib/api';
import { formatDate, formatMoney } from '../../../lib/format';
import { canWrite } from '../../../lib/permissions';
import { Alert, ConfirmDialog, Button, Checkbox, DateField, EmptyState, ErrorAlert, Loading, SelectField, TextField } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';
import { INVOICE_TYPES, invoiceRefusal, uploadWarrantyInvoice } from '../../../lib/warranties';

/**
 * Pilha de documentos por rever (#231, ADR-0037 e ADR-0038). Aprovar cria uma despesa com
 * a conta ou o cartão e a categoria escolhidos aqui; rejeitar só retira o documento da pilha.
 * O servidor decide tudo; este ecrã só mostra e envia a escolha.
 */

export interface DocumentInboxItem {
  id: string;
  documentType: string;
  documentDate: string;
  documentNumber: string;
  issuerNif: string;
  grossTotal: string;
  warnings: string[];
  createdAt: string;
}

/** The Portuguese tax QR gives its totals in euros. The API refuses any other currency or destination. */
const DOCUMENT_CURRENCY = 'EUR';

interface SimilarMovement {
  id: string;
  date: string;
  description: string;
  amount: string;
}

interface InboxPage {
  items: DocumentInboxItem[];
  nextCursor: string | null;
}

export function DocumentInboxPage({ me }: { me: Me }) {
  const { t } = useTranslation('documents');
  const pages = useInfiniteQuery({
    queryKey: queryKeys.documentInbox.all,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<InboxPage>(pageParam ? `/finance/documents/inbox?cursor=${encodeURIComponent(pageParam)}` : '/finance/documents/inbox'),
    getNextPageParam: (last) => last.nextCursor,
  });
  const accounts = useQuery<Account[]>({ queryKey: queryKeys.accounts.all, queryFn: () => api.get<Account[]>('/finance/accounts') });
  const cards = useQuery<CardSummary[]>({ queryKey: queryKeys.cards.all, queryFn: () => api.get<CardSummary[]>('/finance/cards') });
  const categories = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });

  // An approved document leaves the list, so what went wrong with its file is said here, not in its row.
  const [notKept, setNotKept] = useState<{ name: string; error: unknown } | null>(null);

  const items = pages.data?.pages.flatMap((p) => p.items) ?? [];
  const writable = canWrite(me);

  return (
    <section>
      <h1>{t('title')}</h1>
      <p className="muted small flush">{t('intro')}</p>
      {pages.isError && <ErrorAlert error={pages.error} />}
      {notKept && (
        <>
          <Alert tone="warning">{t('invoiceNotKept', { name: notKept.name })}</Alert>
          <ErrorAlert error={notKept.error} />
        </>
      )}
      {pages.isPending && <Loading label={t('loading')} />}
      {pages.isSuccess && items.length === 0 && <EmptyState title={t('empty')} />}
      <ul className="inbox-list">
        {items.map((item) => (
          <DocumentRow
            key={item.id}
            item={item}
            writable={writable}
            accounts={(accounts.data ?? []).filter((a) => a.currency === DOCUMENT_CURRENCY)}
            cards={(cards.data ?? []).filter((c) => c.currency === DOCUMENT_CURRENCY)}
            categories={(categories.data ?? []).filter((c) => c.type === 'EXPENSE')}
            locale={me.household.locale}
            onInvoiceResult={(error) => setNotKept(error ? { name: `${item.documentType} ${item.documentNumber}`, error } : null)}
          />
        ))}
      </ul>
      {pages.hasNextPage && (
        <Button variant="secondary" onClick={() => void pages.fetchNextPage()} busy={pages.isFetchingNextPage} busyLabel={t('loading')}>
          {t('loadMore')}
        </Button>
      )}
    </section>
  );
}

/** Guarda o ficheiro da nota em cada produto que esta aprovação acabou de criar, e só nesses. */
export async function keepInvoiceFor(productIds: string[], file: File): Promise<void> {
  for (const id of productIds) await uploadWarrantyInvoice(id, file);
}

/** Um produto escrito no ecrã de revisão, antes de ser gravado com a despesa. */
interface ProductDraft {
  name: string;
  endDate: string;
}

/**
 * Prepara os produtos para a aprovação: sem nome não entra; sem fim de garantia entra só o nome.
 * A garantia começa na data do documento (o servidor trata disso).
 */
export function productsToRegister(drafts: ProductDraft[], documentDate: string) {
  return drafts
    .filter((p) => p.name.trim() !== '')
    .map((p) => ({
      name: p.name.trim(),
      purchaseDate: documentDate,
      warranties: p.endDate ? [{ kind: 'LEGAL' as const, startDate: documentDate, endDate: p.endDate }] : [],
    }));
}

function DocumentRow({
  item,
  writable,
  accounts,
  cards,
  categories,
  locale,
  onInvoiceResult,
}: {
  item: DocumentInboxItem;
  writable: boolean;
  accounts: Account[];
  cards: CardSummary[];
  categories: Category[];
  locale: string;
  /** Called after an approval: null, or why the file of the invoice was not kept. */
  onInvoiceResult: (error: unknown) => void;
}) {
  const { t } = useTranslation('documents');
  const queryClient = useQueryClient();
  const [target, setTarget] = useState(''); // "account:<id>" ou "card:<id>"
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [separate, setSeparate] = useState(false);
  /** Produtos com garantia desta compra. Pão e outros bens sem garantia não entram aqui. */
  const [withProducts, setWithProducts] = useState(false);
  const [products, setProducts] = useState<ProductDraft[]>([]);
  /** Opcional: guardar a nota (PDF ou imagem) ligada a cada produto desta compra. */
  const [keepInvoice, setKeepInvoice] = useState(false);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);

  const [kind, sourceId] = target.split(':');
  const source: { accountId?: string; cardId?: string } = kind === 'account' ? { accountId: sourceId } : { cardId: sourceId };
  // What the chosen account or card already holds that may be this very purchase.
  const similar = useQuery<SimilarMovement[]>({
    queryKey: queryKeys.documentSimilar.one(item.id, target),
    enabled: target !== '',
    queryFn: () => api.get<SimilarMovement[]>(`/finance/documents/inbox/${item.id}/similar?${new URLSearchParams(source)}`),
  });
  const matches = similar.data ?? [];

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.documentInbox.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.warranties.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all });
  };

  const approve = useMutation({
    mutationFn: (linkToTransactionId: string | void) =>
      api.post<{ transactionId: string; productIds: string[] }>(`/finance/documents/inbox/${item.id}/approve`, {
        ...source,
        categoryId,
        currency: DOCUMENT_CURRENCY,
        linkToTransactionId: linkToTransactionId || undefined,
        separateMovement: (!linkToTransactionId && separate) || undefined,
        products: withProducts ? productsToRegister(products, item.documentDate) : undefined,
      }),
    onSuccess: async (result) => {
      setError(null);
      try {
        if (keepInvoice && invoiceFile && withProducts) await keepInvoiceFor(result.productIds, invoiceFile);
        onInvoiceResult(null);
      } catch (caught) {
        // A despesa já está gravada: o aviso diz só que a nota não ficou, e a página Garantias serve para a anexar.
        onInvoiceResult(caught);
      }
      refresh();
    },
    onError: (e) => setError(e),
  });

  const reject = useMutation({
    mutationFn: () => api.post(`/finance/documents/inbox/${item.id}/reject`),
    onSuccess: () => {
      setError(null);
      refresh();
    },
    onError: (e) => setError(e),
  });

  const [rejecting, setRejecting] = useState(false);
  const busy = approve.isPending || reject.isPending;
  const ready = target !== '' && categoryId !== '' && (matches.length === 0 || separate);

  return (
    <li className="inbox-item">
      <h2>
        {item.documentType} {item.documentNumber}
      </h2>
      <p className="flush">
        {t('item.meta', {
          date: formatDate(item.documentDate, locale),
          nif: item.issuerNif,
          total: formatMoney(item.grossTotal, DOCUMENT_CURRENCY, locale),
        })}
      </p>
      {item.warnings.length > 0 && (
        <ul>
          {item.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {error !== null && <ErrorAlert error={error} />}
      {writable && (
        <div className="inbox-item__actions">
          <SelectField
            label={t('item.accountOrCard')}
            value={target}
            onChange={(next) => {
              setTarget(next);
              // The answer belonged to the movements of the other account.
              setSeparate(false);
              setError(null);
            }}
            hint={t('item.currencyHint', { currency: DOCUMENT_CURRENCY })}
          >
            <option value="">{t('item.choose')}</option>
            {accounts.map((a) => (
              <option key={a.id} value={`account:${a.id}`}>
                {t('item.account', { name: a.name })}
              </option>
            ))}
            {cards.map((c) => (
              <option key={c.id} value={`card:${c.id}`}>
                {t('item.card', { name: c.name })}
              </option>
            ))}
          </SelectField>
          <SelectField label={t('item.category')} value={categoryId} onChange={setCategoryId}>
            <option value="">{t('item.choose')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </SelectField>
          <ErrorAlert error={similar.error} />
          {matches.length > 0 && (
            <div role="group" aria-label={t('item.similarTitle')}>
              <p className="flush">{t('item.similarTitle')}</p>
              <ul>
                {matches.map((m) => (
                  <li key={m.id}>
                    {t('item.similarLine', {
                      date: formatDate(m.date, locale),
                      description: m.description,
                      amount: formatMoney(m.amount, DOCUMENT_CURRENCY, locale),
                    })}{' '}
                    <Button variant="secondary" onClick={() => approve.mutate(m.id)} disabled={categoryId === '' || busy}>
                      {t('item.link')}
                    </Button>
                  </li>
                ))}
              </ul>
              <Checkbox label={t('item.separate')} checked={separate} onChange={setSeparate} />
            </div>
          )}
          <Checkbox label={t('item.hasWarranties')} checked={withProducts} onChange={setWithProducts} />
          {withProducts && (
            <fieldset>
              <legend>{t('item.productsTitle')}</legend>
              <p className="muted small flush">{t('item.productsHint')}</p>
              {products.map((p, index) => (
                <div className="form-row" key={index}>
                  <TextField
                    label={t('item.productName')}
                    value={p.name}
                    onChange={(name) => setProducts(products.map((q, i) => (i === index ? { ...q, name } : q)))}
                  />
                  <DateField
                    label={t('item.productEnd')}
                    value={p.endDate}
                    onChange={(endDate) => setProducts(products.map((q, i) => (i === index ? { ...q, endDate } : q)))}
                    hint={t('item.productEndHint')}
                  />
                  <Button variant="secondary" onClick={() => setProducts(products.filter((_, i) => i !== index))}>
                    {t('item.removeProduct')}
                  </Button>
                </div>
              ))}
              <Button variant="secondary" onClick={() => setProducts([...products, { name: '', endDate: '' }])}>
                {t('item.addProduct')}
              </Button>
            </fieldset>
          )}
          {withProducts && productsToRegister(products, item.documentDate).length > 0 && (
            <div>
              <Checkbox label={t('item.keepInvoice')} checked={keepInvoice} onChange={setKeepInvoice} />
              {keepInvoice && (
                <label className="field">
                  <span>{t('item.invoiceFile')}</span>
                  <input
                    type="file"
                    accept={INVOICE_TYPES.join(',')}
                    onChange={(event) => {
                      // Refused now, before the expense is recorded without its invoice.
                      const file = event.target.files?.[0] ?? null;
                      const refusal = file && invoiceRefusal(file);
                      if (refusal) event.target.value = '';
                      setInvoiceFile(refusal ? null : file);
                      setError(refusal);
                    }}
                  />
                  <span className="muted small">{t('item.keepInvoiceHint')}</span>
                </label>
              )}
            </div>
          )}
          <Button onClick={() => approve.mutate()} disabled={!ready || busy} busy={approve.isPending} busyLabel={t('item.saving')}>
            {t('item.approve')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => setRejecting(true)}
            disabled={busy}
            busy={reject.isPending}
            busyLabel={t('item.saving')}
          >
            {t('item.reject')}
          </Button>
        </div>
      )}
      {rejecting && (
        <ConfirmDialog
          title={t('confirmReject.title')}
          confirmLabel={t('confirmReject.confirm')}
          danger
          onCancel={() => setRejecting(false)}
          onConfirm={() => {
            setRejecting(false);
            reject.mutate();
          }}
        >
          <p>{t('confirmReject.body', { name: `${item.documentType} ${item.documentNumber}` })}</p>
        </ConfirmDialog>
      )}
    </li>
  );
}
