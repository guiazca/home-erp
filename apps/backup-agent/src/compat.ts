/**
 * Compatibilidade entre um backup e o sistema de destino.
 *
 * A decisão NÃO se apoia na versão semântica: compara as migrations Prisma
 * realmente aplicadas na base restaurada (lida do próprio dump, no ensaio
 * isolado) com as da base em produção. Os metadados do backup (versão da
 * aplicação, lista de migrations) servem de segunda opinião: se discordarem do
 * dump, o backup é recusado.
 */

export type AckCode = 'legacy' | 'newer-version' | 'older-schema' | 'empty-target';
/** Reconhecimentos que a interface/serviço aceitam. Os outros só pelo procedimento de recuperação no anfitrião. */
export const SERVICE_ACKS: AckCode[] = ['legacy', 'newer-version'];
export const ALL_ACKS: AckCode[] = ['legacy', 'newer-version', 'older-schema', 'empty-target'];

export interface CompatInput {
  /** Migrations concluídas na base restaurada do backup (ordenadas). */
  backupMigrations: string[];
  /** Migrations falhadas/incompletas na base restaurada. */
  backupUnfinished: number;
  /** Migrations concluídas na base de destino; null se não existe a tabela. */
  liveMigrations: string[] | null;
  /** Metadados escritos pelo backup.sh (0.2.0+); null num backup antigo. */
  metadata: { migrations: string[]; appVersion: string | null } | null;
  currentVersion: string | null;
  ack: ReadonlySet<string>;
}

export interface CompatReason {
  code: string;
  message: string;
  /** Pode ser aceite com um reconhecimento explícito (`ack`). */
  ackCode: AckCode | null;
  acknowledged: boolean;
}

export interface CompatResult {
  status: 'compatible' | 'blocked';
  reasons: CompatReason[];
}

const isStrictPrefix = (shorter: string[], longer: string[]): boolean =>
  shorter.length < longer.length && shorter.every((m, i) => m === longer[i]);

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((m, i) => m === b[i]);

/** Compara x.y.z; devolve null se alguma não for semver simples. */
export function compareVersions(a: string | null, b: string | null): number | null {
  const parse = (v: string | null): number[] | null => {
    const m = v ? /^(\d+)\.(\d+)\.(\d+)/.exec(v) : null;
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export function evaluateCompat(input: CompatInput): CompatResult {
  const reasons: CompatReason[] = [];
  const add = (code: string, message: string, ackCode: AckCode | null = null) =>
    reasons.push({ code, message, ackCode, acknowledged: ackCode !== null && input.ack.has(ackCode) });
  const b = input.backupMigrations;
  const l = input.liveMigrations;

  if (b.length === 0) add('unknown-schema', 'O backup não tem migrations registadas: não é possível provar a que esquema pertence.');
  if (input.backupUnfinished > 0) add('unfinished-migrations', `O backup tem ${input.backupUnfinished} migration(s) por concluir ou falhada(s).`);

  if (input.metadata) {
    if (!same(input.metadata.migrations, b)) {
      add('metadata-mismatch', 'Os metadados do backup não coincidem com as migrations do dump: o backup está inconsistente ou foi adulterado.');
    }
  } else {
    add('legacy', 'Backup sem metadados de compatibilidade (anterior à 0.2.0): a compatibilidade foi apurada só pelo conteúdo do dump.', 'legacy');
  }

  if (b.length > 0) {
    if (l === null) {
      add('empty-target', 'A base de destino não tem a tabela de migrations (base vazia ou nova): o esquema de destino é desconhecido.', 'empty-target');
    } else if (!same(b, l)) {
      if (isStrictPrefix(l, b)) {
        add('newer-schema', 'O backup é de um esquema MAIS RECENTE que o da aplicação instalada. Atualize a aplicação antes de restaurar.');
      } else if (isStrictPrefix(b, l)) {
        add('older-schema', `O backup é de um esquema mais antigo (${l.length - b.length} migration(s) em falta). O restauro não altera o esquema: a aplicação só funciona depois de aplicar as migrations (reinício da API). Só pelo procedimento de recuperação (recover.sh --allow-older-schema).`, 'older-schema');
      } else {
        add('diverged', 'O histórico de migrations do backup diverge do da base de destino: não são compatíveis.');
      }
    } else if (input.metadata) {
      // Esquema igual: a versão da aplicação só avisa, nunca prova compatibilidade por si.
      const cmp = compareVersions(input.metadata.appVersion, input.currentVersion);
      if (cmp !== null && cmp > 0) {
        add('newer-version', `O backup foi criado por uma versão mais recente (${input.metadata.appVersion}) que a instalada (${input.currentVersion}), embora com o mesmo esquema.`, 'newer-version');
      }
    }
  }

  const blocked = reasons.some((r) => !r.acknowledged);
  return { status: blocked ? 'blocked' : 'compatible', reasons };
}
