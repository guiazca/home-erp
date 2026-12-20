import type { Dispatch, SetStateAction } from 'react';
import type { BackupSet, BackupStatus } from '../lib/api';
import { acksShownFor, problem } from './backup-display';

type AcksShown = ReturnType<typeof acksShownFor>;

type RestoreFormProps = {
  restoring: string;
  restoringSet: BackupSet | undefined;
  st: BackupStatus;
  shownAcks: AcksShown;
  confirm: string;
  setConfirm: Dispatch<SetStateAction<string>>;
  password: string;
  setPassword: Dispatch<SetStateAction<string>>;
  ackLegacy: boolean;
  setAckLegacy: Dispatch<SetStateAction<boolean>>;
  ackNewer: boolean;
  setAckNewer: Dispatch<SetStateAction<boolean>>;
  ackUnverified: boolean;
  setAckUnverified: Dispatch<SetStateAction<boolean>>;
  restore: { mutate: (name: string) => void; error: unknown; isPending: boolean };
  busy: boolean;
  setRestoring: Dispatch<SetStateAction<string | null>>;
};

/** The restore confirmation: typed confirmation, password and the acknowledgements shown for this backup. */
export function BackupRestoreForm({
  restoring,
  restoringSet,
  st,
  shownAcks,
  confirm,
  setConfirm,
  password,
  setPassword,
  ackLegacy,
  setAckLegacy,
  ackNewer,
  setAckNewer,
  ackUnverified,
  setAckUnverified,
  restore,
  busy,
  setRestoring,
}: RestoreFormProps) {
  return (
    <form
      className="card stack"
      style={{ marginTop: 'var(--space-4)', borderColor: 'var(--color-negative)' }}
      onSubmit={(e) => {
        e.preventDefault();
        restore.mutate(restoring);
      }}
    >
      <h2 style={{ margin: 0 }} className="negative">
        Restaurar {restoring}
      </h2>
      <p style={{ margin: 0 }}>
        Isto <strong>substitui a base de dados e os ficheiros atuais</strong> pelo conteúdo deste backup. Tudo o que foi
        registado depois dele deixa de estar visível.
      </p>
      <ol className="small" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
        <li>O backup é verificado e restaurado primeiro num ambiente isolado.</li>
        <li>É criado um backup de segurança do estado atual (guardado, nunca apagado automaticamente).</li>
        <li>A aplicação fica em manutenção (todos os pedidos recusados) durante o restauro, que demora alguns minutos.</li>
        <li>A base e os ficheiros são trocados; se a verificação final falhar, o estado anterior é reposto.</li>
      </ol>
      <p className="small" style={{ margin: 0 }}>
        <strong>Acessos:</strong> mantêm-se as palavras-passe atuais, os acessos retirados continuam retirados, quem
        está em só leitura continua assim e o registo público fica fechado. O que não puder ser confirmado fica
        bloqueado até o rever em Família → Acessos. Todas as sessões terminam: terá de entrar de novo.
      </p>
      <p className="small muted" style={{ margin: 0 }}>
        Antes de restaurar, o ensaio isolado compara as migrations do backup com as da base atual. Um backup de esquema mais
        recente, divergente ou inconsistente é sempre recusado; um de esquema mais antigo só se restaura pelo procedimento de
        recuperação no anfitrião (<code>recover.sh --allow-older-schema</code>), porque o restauro não altera o esquema.
      </p>
      {shownAcks.unverified && (
        <div className="alert alert--warning" role="alert">
          <p className="small" style={{ margin: 0 }}>
            <strong>Não foi possível determinar a compatibilidade das versões.</strong> O backup foi criado pela versão «{restoringSet?.appVersion ?? 'não registada'}» e a instalada é «{st.appVersion}»; não são versões SemVer comparáveis. O esquema e as restantes verificações continuam a ser aplicados.
          </p>
          <label className="small row" style={{ gap: 'var(--space-2)' }}>
            <input type="checkbox" checked={ackUnverified} onChange={(e) => setAckUnverified(e.target.checked)} />
            Reconheço que a compatibilidade destas versões não pode ser confirmada e quero restaurar mesmo assim.
          </label>
        </div>
      )}
      {shownAcks.legacy && (
        <label className="small row" style={{ gap: 'var(--space-2)' }}>
          <input type="checkbox" checked={ackLegacy} onChange={(e) => setAckLegacy(e.target.checked)} />
          Este backup é anterior à 0.2.0 (sem metadados de compatibilidade). Reconheço que a compatibilidade só é apurada pelo conteúdo do dump.
        </label>
      )}
      {shownAcks.newer && (
        <label className="small row" style={{ gap: 'var(--space-2)' }}>
          <input type="checkbox" checked={ackNewer} onChange={(e) => setAckNewer(e.target.checked)} />
          Foi criado pela versão {restoringSet?.appVersion} (instalada: {st.appVersion}). Se for mais recente, reconheço o risco; o esquema continua a ser verificado.
        </label>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="rs-confirm">
            Escreva <code>RESTAURAR {restoring}</code>
          </label>
          <input id="rs-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" required />
        </div>
        <div className="field">
          <label htmlFor="rs-pass">A sua palavra-passe</label>
          <input id="rs-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
      </div>
      {problem(restore.error) && <div className="alert alert--error" role="alert">{problem(restore.error)}</div>}
      <div className="row">
        <button type="submit" style={{ background: 'var(--color-negative)' }} disabled={confirm !== `RESTAURAR ${restoring}` || !password || (shownAcks.unverified && !ackUnverified) || restore.isPending || busy}>
          {restore.isPending ? 'A iniciar…' : 'Restaurar este backup'}
        </button>
        <button type="button" className="secondary" onClick={() => setRestoring(null)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
