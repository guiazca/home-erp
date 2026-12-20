import type { Dispatch, SetStateAction } from 'react';
import type { BackupSchedule, BackupStatus, Me } from '../lib/api';
import { formatBytes, formatDateTime, problem, WEEKDAYS } from './backup-display';

type Dest = BackupStatus['destinations'][number] | undefined;

type ScheduleFormProps = {
  st: BackupStatus;
  dest: Dest;
  locale: Me['household']['locale'];
  destId: string;
  setDestId: Dispatch<SetStateAction<string>>;
  kind: BackupSchedule['kind'];
  setKind: Dispatch<SetStateAction<BackupSchedule['kind']>>;
  weekday: number;
  setWeekday: Dispatch<SetStateAction<number>>;
  time: string;
  setTime: Dispatch<SetStateAction<string>>;
  keepLast: string;
  setKeepLast: Dispatch<SetStateAction<string>>;
  dirty: boolean;
  setDirty: Dispatch<SetStateAction<boolean>>;
  save: { error: unknown; isPending: boolean; isSuccess: boolean; mutate: () => void };
};

/** Destino, agendamento e retenção: the only place the schedule is edited. */
export function BackupScheduleForm({
  st,
  dest,
  locale,
  destId,
  setDestId,
  kind,
  setKind,
  weekday,
  setWeekday,
  time,
  setTime,
  keepLast,
  setKeepLast,
  dirty,
  setDirty,
  save,
}: ScheduleFormProps) {
  return (
    <form
      className="card stack"
      style={{ marginTop: 'var(--space-4)' }}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      onChange={() => setDirty(true)}
    >
      <h2 style={{ margin: 0 }}>Destino, agendamento e retenção</h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="bk-dest">Destino no servidor</label>
          <select id="bk-dest" value={destId} onChange={(e) => setDestId(e.target.value)}>
            {st.destinations.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id}
                {d.ok ? '' : ' (indisponível)'}
              </option>
            ))}
          </select>
          <span className="small muted">
            Só os destinos autorizados na instalação (BACKUP_DESTINATIONS). Não se escrevem caminhos aqui.
          </span>
        </div>
        <div className="field">
          <label htmlFor="bk-kind">Backups automáticos</label>
          <select id="bk-kind" value={kind} onChange={(e) => setKind(e.target.value as BackupSchedule['kind'])}>
            <option value="off">Desligados</option>
            <option value="daily">Diários</option>
            <option value="weekly">Semanais</option>
          </select>
        </div>
        {kind === 'weekly' && (
          <div className="field">
            <label htmlFor="bk-weekday">Dia da semana</label>
            <select id="bk-weekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind !== 'off' && (
          <div className="field">
            <label htmlFor="bk-time">Hora ({st.timezone})</label>
            <input id="bk-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
          </div>
        )}
        <div className="field">
          <label htmlFor="bk-keep">Retenção (backups a manter)</label>
          <input id="bk-keep" type="number" min={1} max={365} value={keepLast} onChange={(e) => setKeepLast(e.target.value)} required />
        </div>
      </div>
      {dest && (
        <p className="small muted" style={{ margin: 0 }}>
          {dest.ok ? (
            <>
              Destino utilizável
              {dest.freeBytes !== null && ` — ${formatBytes(dest.freeBytes)} livres de ${formatBytes(dest.totalBytes)}`}.
            </>
          ) : (
            <span className="negative">Destino indisponível: {dest.problem}</span>
          )}
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        {st.config.schedule.kind === 'off'
          ? 'Sem backups automáticos.'
          : `Próximo backup automático: ${formatDateTime(st.config.nextRun, locale)}. Corre no servidor, sem precisar de nenhum browser aberto.`}{' '}
        Os backups automáticos e manuais mais antigos que os {st.config.retention.keepLast} mais recentes são apagados depois de
        cada backup verificado, exceto o mais recente que passou um ensaio de restauro. Os backups de segurança pré-restauro
        e as pastas incompletas ou com data futura nunca são apagados automaticamente.
      </p>
      {problem(save.error) && <div className="alert alert--error" role="alert">{problem(save.error)}</div>}
      <div className="row">
        <button type="submit" disabled={save.isPending || !dirty}>
          {save.isPending ? 'A guardar…' : 'Guardar'}
        </button>
        {save.isSuccess && !dirty && <span className="small positive">Guardado.</span>}
      </div>
    </form>
  );
}
