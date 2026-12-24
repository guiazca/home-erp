import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';

/** Mesmos limites que o servidor (AVATAR_MAX_BYTES). A validação aqui é só para responder cedo. */
const MAX_BYTES = 256 * 1024;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
/** Relative to the API base; the session cookie authorises the request. */
const AVATAR_PATH = '/profile/avatar';

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function AvatarSection({ hasAvatar }: { hasAvatar: boolean }) {
  const { t } = useTranslation('profile');
  const queryClient = useQueryClient();
  // Changes the image URL after an upload, so the browser does not show the old picture.
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  const refresh = () => {
    for (const key of ['profile', 'me']) void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return api.put<{ hasAvatar: true }>(AVATAR_PATH, { dataBase64: toBase64(bytes) });
    },
    onSuccess: () => {
      setRevision((r) => r + 1);
      setMessage({ kind: 'ok', text: t('avatar.saved') });
      refresh();
    },
    onError: () => setMessage({ kind: 'error', text: t('avatar.uploadError') }),
  });

  const remove = useMutation({
    mutationFn: () => api.del<{ hasAvatar: false }>(AVATAR_PATH),
    onSuccess: () => {
      setRevision((r) => r + 1);
      setMessage({ kind: 'ok', text: t('avatar.removed') });
      refresh();
    },
    onError: () => setMessage({ kind: 'error', text: t('avatar.removeError') }),
  });

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      setMessage({ kind: 'error', text: t('avatar.typeNotAllowed') });
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage({ kind: 'error', text: t('avatar.tooLarge') });
      return;
    }
    setMessage(null);
    upload.mutate(file);
  };

  const busy = upload.isPending || remove.isPending;

  return (
    <section className="avatar-section" aria-labelledby="avatar-title">
      <h2 id="avatar-title">{t('avatar.title')}</h2>
      <p id="avatar-hint" className="hint">
        {t('avatar.hint')}
      </p>
      <div className="avatar-preview">
        {hasAvatar ? (
          <img src={`/api/v1${AVATAR_PATH}?r=${revision}`} alt={t('avatar.alt')} width={96} height={96} />
        ) : (
          <span className="avatar-none">{t('avatar.none')}</span>
        )}
      </div>
      <div className="avatar-actions">
        <label className="btn" htmlFor="avatar-file">
          {t('avatar.choose')}
        </label>
        <input
          id="avatar-file"
          type="file"
          accept={ALLOWED_TYPES.join(',')}
          aria-describedby="avatar-hint"
          className="visually-hidden"
          disabled={busy}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {hasAvatar && (
          <button type="button" className="btn btn--secondary" disabled={busy} onClick={() => remove.mutate()}>
            {t('avatar.remove')}
          </button>
        )}
      </div>
      {message && (
        <div role="status" className={message.kind === 'error' ? 'alert alert--error' : 'alert alert--info'}>
          {message.text}
        </div>
      )}
    </section>
  );
}
