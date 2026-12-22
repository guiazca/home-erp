import type { Dispatch, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import type { BackupSchedule, BackupStatus, Me } from '../lib/api';
import { Alert, Button } from '../ui';
import { formatBytes, formatDateTime, problem, WEEKDAY_KEYS } from './backup-display';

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
  const { t } = useTranslation('backup');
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
      <h2 style={{ margin: 0 }}>{t('schedule.title')}</h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="bk-dest">{t('schedule.destination')}</label>
          <select id="bk-dest" value={destId} onChange={(e) => setDestId(e.target.value)}>
            {st.destinations.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id}
                {d.ok ? '' : t('schedule.destinationUnavailable')}
              </option>
            ))}
          </select>
          <span className="small muted">{t('schedule.destinationHint')}</span>
        </div>
        <div className="field">
          <label htmlFor="bk-kind">{t('schedule.automatic')}</label>
          <select id="bk-kind" value={kind} onChange={(e) => setKind(e.target.value as BackupSchedule['kind'])}>
            <option value="off">{t('schedule.off')}</option>
            <option value="daily">{t('schedule.daily')}</option>
            <option value="weekly">{t('schedule.weekly')}</option>
          </select>
        </div>
        {kind === 'weekly' && (
          <div className="field">
            <label htmlFor="bk-weekday">{t('schedule.weekday')}</label>
            {/* eslint-disable-next-line no-restricted-syntax -- índice do dia da semana, não é montante */}
            <select id="bk-weekday" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
              {WEEKDAY_KEYS.map((key, i) => (
                <option key={key} value={i}>
                  {t(`weekdays.${key}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        {kind !== 'off' && (
          <div className="field">
            <label htmlFor="bk-time">{t('schedule.time', { timezone: st.timezone })}</label>
            <input id="bk-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
          </div>
        )}
        <div className="field">
          <label htmlFor="bk-keep">{t('schedule.keep')}</label>
          <input id="bk-keep" type="number" min={1} max={365} value={keepLast} onChange={(e) => setKeepLast(e.target.value)} required />
        </div>
      </div>
      {dest && (
        <p className="small muted" style={{ margin: 0 }}>
          {dest.ok ? (
            <>
              {t('schedule.usable')}
              {dest.freeBytes !== null &&
                t('schedule.free', { free: formatBytes(dest.freeBytes), total: formatBytes(dest.totalBytes) })}
              .
            </>
          ) : (
            <span className="negative">{t('schedule.unusable', { problem: dest.problem })}</span>
          )}
        </p>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        {st.config.schedule.kind === 'off'
          ? t('schedule.noAutomatic')
          : t('schedule.nextAutomatic', { date: formatDateTime(st.config.nextRun, locale) })}{' '}
        {t('schedule.retention', { keep: st.config.retention.keepLast })}
      </p>
      {problem(save.error, t('unexpected')) && <Alert>{problem(save.error, t('unexpected'))}</Alert>}
      <div className="row">
        <Button type="submit" disabled={!dirty} busy={save.isPending} busyLabel={t('schedule.saving')}>
          {t('schedule.save')}
        </Button>
        {save.isSuccess && !dirty && <span className="small positive">{t('schedule.saved')}</span>}
      </div>
    </form>
  );
}
