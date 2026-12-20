import type { UseQueryResult } from '@tanstack/react-query';
import { type BackupSet } from '../lib/api';
import { QueryState } from '../ui';
import { formatBytes, formatDateTime } from './backup-display';

type SetsTableProps = {
  sets: UseQueryResult<BackupSet[], Error>;
  locale: string;
  writable: boolean;
  busy: boolean;
  verify: { mutate: (name: string) => void };
  rehearse: { mutate: (name: string) => void };
  onRestore: (name: string) => void;
};

/** The backups kept at the destination, with their state and the actions on each. */
export function BackupSetsTable({ sets, locale, writable, busy, verify, rehearse, onRestore }: SetsTableProps) {
  return (
    <>
      <h2 style={{ marginTop: 'var(--space-6)' }}>Backups no destino</h2>
      {!sets.data ? (
        <QueryState query={sets}>{() => null}</QueryState>
      ) : sets.data.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há backups neste destino.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Tipo</th>
                <th className="num">Tamanho</th>
                <th>Verificação</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {(sets.data ?? []).map((b) => (
                <tr key={b.name}>
                  <td>
                    {formatDateTime(b.createdAt, locale)}
                    <div className="small muted">{b.name}</div>
                  </td>
                  <td>
                    {b.kind === 'prerestore' ? (
                      <span className="badge badge--info">Segurança pré-restauro</span>
                    ) : (
                      <span className="badge badge--neutral">Backup</span>
                    )}
                    {b.legacy && <div className="small muted">Antigo: sem metadados de compatibilidade</div>}
                    {b.retentionCandidate && <div className="small muted">Será apagado pela retenção</div>}
                  </td>
                  <td className="num">{formatBytes(b.sizeBytes)}</td>
                  <td>
                    {b.originalsDamaged > 0 ? (
                      <>
                        <span className="badge badge--negative">Incompleto: não restaurável</span>
                        <div className="small muted">
                          {b.originalsDamaged === 1 ? '1 ficheiro original em falta ou alterado' : `${b.originalsDamaged} ficheiros originais em falta ou alterados`} quando foi feito. Guarda o que existia, mas não pode ser restaurado.
                        </div>
                      </>
                    ) : !b.complete ? (
                      <span className="badge badge--negative">Incompleto</span>
                    ) : b.lastVerify ? (
                      <span className={`badge ${b.lastVerify.ok ? 'badge--positive' : 'badge--negative'}`}>
                        {b.lastVerify.ok ? 'Íntegro' : 'Corrompido'}
                      </span>
                    ) : (
                      <span className="muted small">Por verificar</span>
                    )}
                  </td>
                  <td>
                    <div className="row">
                      {writable && (
                      <>
                      <button className="secondary" disabled={busy} onClick={() => verify.mutate(b.name)}>
                        Verificar
                      </button>
                      <button className="secondary" disabled={busy} onClick={() => rehearse.mutate(b.name)} title="Restaura para uma base temporária e confere os dados, sem tocar na produção">
                        Ensaiar restauro
                      </button>
                      <button
                        className="secondary"
                        disabled={busy || !b.complete || b.originalsDamaged > 0}
                        onClick={() => onRestore(b.name)}
                      >
                        Restaurar…
                      </button>
                      </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
