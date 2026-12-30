import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, API_BASE } from '../../lib/api';
import { Alert, Button, ErrorAlert, Loading } from '../../ui';
import { queryKeys } from '../../lib/query-keys';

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
  // A refusal made here, before anything is sent to the server.
  const [refusal, setRefusal] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const refresh = () => {
    for (const queryKey of [queryKeys.profile.all, queryKeys.me.all]) void queryClient.invalidateQueries({ queryKey });
  };

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return api.put<{ hasAvatar: true }>(AVATAR_PATH, { dataBase64: toBase64(bytes) });
    },
    onMutate: () => {
      setRefusal(null);
      setSaved(null);
    },
    onSuccess: () => {
      setRevision((r) => r + 1);
      setSaved(t('avatar.saved'));
      refresh();
    },
  });

  const remove = useMutation({
    mutationFn: () => api.del<{ hasAvatar: false }>(AVATAR_PATH),
    onMutate: () => {
      setRefusal(null);
      setSaved(null);
    },
    onSuccess: () => {
      setRevision((r) => r + 1);
      setSaved(t('avatar.removed'));
      refresh();
    },
  });

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      setRefusal(t('avatar.typeNotAllowed'));
      return;
    }
    if (file.size > MAX_BYTES) {
      setRefusal(t('avatar.tooLarge'));
      return;
    }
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
          <img src={`${API_BASE}${AVATAR_PATH}?r=${revision}`} alt={t('avatar.alt')} width={96} height={96} />
        ) : (
          <span className="avatar-none">{t('avatar.none')}</span>
        )}
      </div>
      <div className="avatar-actions">
        <label className="button" htmlFor="avatar-file">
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
          <Button variant="secondary" disabled={busy} onClick={() => remove.mutate()}>
            {t('avatar.remove')}
          </Button>
        )}
      </div>
      {busy && <Loading label={t('avatar.busy')} />}
      {refusal && <Alert>{refusal}</Alert>}
      {/* The server's own reason when it gives one (size, type, a limit the client does not know). */}
      {upload.isError && <ErrorAlert error={upload.error} />}
      {remove.isError && <ErrorAlert error={remove.error} />}
      {saved && <Alert tone="info">{saved}</Alert>}
    </section>
  );
}
