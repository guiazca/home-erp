import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { previewMailUnsubscribe, type UnsubscribePreviewView } from './api';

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
    preview.mutate(value);
  };

  const result = preview.data;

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

/** Shows only the host of a link: paths and query strings can carry tokens. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
