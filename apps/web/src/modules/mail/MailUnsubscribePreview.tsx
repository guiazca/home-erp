import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { ApiError } from '../../lib/api';
import { confirmMailUnsubscribe, previewMailUnsubscribe, type UnsubscribePreviewView } from './api';

/**
 * Pré-visualização do cancelamento de subscrição de um remetente. Mostra o mecanismo que seria usado
 * (só o domínio de uma ligação, nunca o endereço completo). Não segue nem envia nada.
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

  const confirm = useMutation<
    { requested: true; httpStatus: number },
    Error,
    { sender: string; host: string; basedOnMessageCount: number }
  >({
    mutationFn: (value) => confirmMailUnsubscribe(accountId, value.sender, value),
  });

  const result = preview.data;
  const confirmable = result !== undefined && result.target.kind === 'https';
  const confirmTo = () => {
    if (!result || result.target.kind !== 'https') return;
    confirm.mutate({ sender: result.sender, host: hostOf(result.target.url), basedOnMessageCount: result.basedOnMessageCount });
  };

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
      {result && <UnsubscribeResult result={result} />}
      {confirmable && (
        <div>
          <p className="muted small">{t('unsubscribe.confirmHelp')}</p>
          <button type="button" className="btn" onClick={confirmTo} disabled={confirm.isPending}>
            {t('unsubscribe.confirm')}
          </button>
        </div>
      )}
      {confirm.isSuccess && <p role="status">{t('unsubscribe.requested')}</p>}
      {confirm.isError && (
        <p role="alert" className="muted small flush">
          {confirmErrorText(confirm.error, t)}
        </p>
      )}
    </section>
  );
}

function UnsubscribeResult({ result }: { result: UnsubscribePreviewView }) {
  const { t } = useTranslation('mail');
  const target = result.target;
  if (target.kind === 'https') {
    return <p>{t('unsubscribe.viaLink', { host: hostOf(target.url) })}</p>;
  }
  if (target.kind === 'mailto') {
    return <p>{t('unsubscribe.viaEmail', { address: target.address })}</p>;
  }
  return <p className="muted small">{t('unsubscribe.none')}</p>;
}

/** The message for a failed confirmation, by status. A 409 means the sender changed since the preview. */
function confirmErrorText(error: Error, t: (key: string) => string): string {
  if (error instanceof ApiError && error.status === 503) return t('unsubscribe.unavailable');
  if (error instanceof ApiError && error.status === 409) return t('unsubscribe.stale');
  return t('unsubscribe.requestFailed');
}

/** Shows only the host of a link: paths and query strings can carry tokens. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
