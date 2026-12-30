import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api';
import {
  confirmMailUnsubscribe,
  previewMailUnsubscribe,
  type UnsubscribeConfirmationView,
  type UnsubscribePreviewView,
  type UnsubscribeResultView,
} from './api';
import { MailBlockSender } from './MailBlockSender';

/**
 * Cancelamento de subscrição de um remetente. A pré-visualização diz sempre qual o método e não envia
 * nada: um clique (RFC 8058, só com o domínio da ligação à vista), um e-mail de cancelamento com o
 * texto à vista, ou a página do remetente. Os dois primeiros são feitos pela aplicação, depois de
 * confirmados. Sem nenhum, ou se o remetente não cumprir, resta o bloqueio.
 */
export function MailUnsubscribePreview({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail');
  const [sender, setSender] = useState('');
  const [needsSender, setNeedsSender] = useState(false);

  const preview = useMutation<UnsubscribePreviewView, Error, string>({
    mutationFn: (value) => previewMailUnsubscribe(accountId, value),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = sender.trim();
    setNeedsSender(value.length === 0);
    if (value.length === 0) return;
    // A new preview replaces the last confirmation: its result must not describe another sender.
    confirm.reset();
    preview.mutate(value);
  };

  const confirm = useMutation<UnsubscribeResultView, Error, UnsubscribeConfirmationView>({
    mutationFn: (value) => confirmMailUnsubscribe(accountId, value.sender, value),
  });

  const result = preview.data;
  const target = result?.target;
  // Once sent, the same request is not offered again.
  const confirmable = (target?.kind === 'mailto' || (target?.kind === 'https' && target.oneClick)) && !confirm.isSuccess;
  const confirmTo = () => {
    if (!result || result.target.kind === 'none') return;
    const { sender: from, basedOnMessageCount, target: to } = result;
    confirm.mutate({ sender: from, basedOnMessageCount, ...(to.kind === 'mailto' ? { address: to.address } : { host: hostOf(to.url) }) });
  };
  const pageUrl = target?.kind === 'mailto' ? target.pageUrl : target?.kind === 'https' && !target.oneClick ? target.url : null;

  return (
    <section className="section-gap-sm" aria-labelledby="mail-unsubscribe-title">
      <h3 id="mail-unsubscribe-title">{t('unsubscribe.title')}</h3>
      <p className="muted small">{t('unsubscribe.intro')}</p>
      <form className="toolbar" onSubmit={submit}>
        <label>
          <span>{t('unsubscribe.sender')}</span>
          <input type="text" value={sender} onChange={(event) => setSender(event.target.value)} />
        </label>
        <button type="submit" className="btn btn-ghost" disabled={preview.isPending}>
          {t('unsubscribe.submit')}
        </button>
      </form>

      {needsSender && (
        <p role="alert" className="muted small flush">
          {t('unsubscribe.needSender')}
        </p>
      )}
      {preview.isError && (
        <p role="alert" className="muted small flush">
          {t('unsubscribe.failed')}
        </p>
      )}
      {/* Once sent, the preview would still say that nothing was. */}
      {result && !confirm.isSuccess && <UnsubscribeResult result={result} />}
      {confirmable && (
        <div>
          <button type="button" className="btn" onClick={confirmTo} disabled={confirm.isPending}>
            {t(target.kind === 'mailto' ? 'unsubscribe.confirmEmail' : 'unsubscribe.confirm')}
          </button>
        </div>
      )}
      {pageUrl !== null && !confirm.isSuccess && (
        <p>
          {target?.kind === 'mailto' && <>{t('unsubscribe.orPage')} </>}
          <a href={pageUrl} target="_blank" rel="noopener noreferrer">
            {t('unsubscribe.openPage')}
          </a>
        </p>
      )}
      {confirm.isSuccess && <p role="status">{t(`unsubscribe.requested.${confirm.data.method}`, { to: target && sentTo(target) })}</p>}
      {confirm.isError && (
        <p role="alert" className="muted small flush">
          {confirmErrorText(confirm.error, t)}
        </p>
      )}
      {result?.sender.includes('@') && <MailBlockSender key={result.sender} accountId={accountId} sender={result.sender} />}
    </section>
  );
}

/** What the server writes when the sender asks for no text of its own. */
const DEFAULT_TEXT = 'unsubscribe';

function UnsubscribeResult({ result }: { result: UnsubscribePreviewView }) {
  const { t } = useTranslation('mail');
  const target = result.target;
  if (target.kind === 'https') {
    return <p>{t(target.oneClick ? 'unsubscribe.viaLink' : 'unsubscribe.viaPage', { host: hostOf(target.url) })}</p>;
  }
  if (target.kind === 'mailto') {
    return (
      <>
        <p>{t('unsubscribe.viaEmail', { address: target.address })}</p>
        <dl className="small">
          <dt>{t('unsubscribe.emailSubject')}</dt>
          <dd>{target.subject ?? DEFAULT_TEXT}</dd>
          <dt>{t('unsubscribe.emailBody')}</dt>
          <dd>{target.body ?? DEFAULT_TEXT}</dd>
        </dl>
      </>
    );
  }
  return <p>{t('unsubscribe.none')}</p>;
}

/** The message for a failed confirmation, by status. A 409 means the sender changed since the preview. */
function confirmErrorText(error: Error, t: (key: string) => string): string {
  if (error instanceof ApiError && error.status === 503) return t('unsubscribe.unavailable');
  if (error instanceof ApiError && error.problem.messageCode === 'MAIL_UNSUBSCRIBE_NOT_ONE_CLICK') return t('unsubscribe.notOneClick');
  if (error instanceof ApiError && error.problem.messageCode === 'MAIL_GMAIL_RECONNECT') return t('state.RECONNECT');
  if (error instanceof ApiError && error.status === 409) return t('unsubscribe.stale');
  return t('unsubscribe.requestFailed');
}

/** Where the request went: an address, or the host of a link. */
const sentTo = (target: UnsubscribePreviewView['target']): string =>
  target.kind === 'mailto' ? target.address : target.kind === 'https' ? hostOf(target.url) : '';

/** Shows only the host of a link: paths and query strings can carry tokens. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
