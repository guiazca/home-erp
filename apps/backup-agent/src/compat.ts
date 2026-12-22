/**
 * Compatibilidade entre um backup e o sistema de destino.
 *
 * A decisão NÃO se apoia na versão semântica: compara as migrations Prisma
 * realmente aplicadas na base restaurada (lida do próprio dump, no ensaio
 * isolado) com as da base em produção. Os metadados do backup (versão da
 * aplicação, lista de migrations) servem de segunda opinião: se discordarem do
 * dump, o backup é recusado.
 */

export type AckCode = 'legacy' | 'newer-version' | 'unverified-version' | 'older-schema' | 'empty-target';
/** Reconhecimentos que a interface/serviço aceitam. Os outros só pelo procedimento de recuperação no anfitrião. */
export const SERVICE_ACKS: AckCode[] = ['legacy', 'newer-version', 'unverified-version'];
export const ALL_ACKS: AckCode[] = ['legacy', 'newer-version', 'unverified-version', 'older-schema', 'empty-target'];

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

/** Expressão oficial de semver.org (2.0.0), ancorada nos dois extremos. Igual à de scripts/release/lib.mjs. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

function parseSemver(v: string | null): { core: number[]; pre: string[] } | null {
  const m = v ? SEMVER.exec(v) : null;
  return m ? { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] } : null;
}

/** Precedência de um identificador de pré-lançamento (§11.4): numéricos comparam-se como números e valem menos. */
function comparePreId(x: string, y: string): number {
  const nx = /^\d+$/.test(x);
  const ny = /^\d+$/.test(y);
  if (nx && ny) return Number(x) - Number(y);
  if (nx) return -1;
  if (ny) return 1;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Precedência semver 2.0.0 (§11): devolve <0, 0 ou >0; o metadado de build é ignorado.
 * Devolve null se alguma não for semver. Um pré-lançamento é anterior à versão estável
 * com o mesmo número (BKP-017: antes era tratado como igual).
 */
export function compareVersions(a: string | null, b: string | null): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    const d = (pa.core[i] ?? 0) - (pb.core[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1;
  if (pb.pre.length === 0) return -1;
  const n = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < n; i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const d = comparePreId(x, y);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Reconhecimentos pedidos que nenhum motivo deste restauro exige. Um pedido assim é
 * ignorado: quem o pediu tem de ser informado, porque a confirmação não se aplicou.
 */
export function unusedAcks(result: CompatResult, ack: ReadonlySet<string>): string[] {
  return [...ack].filter((a) => !result.reasons.some((r) => r.ackCode === a));
}

export function evaluateCompat(input: CompatInput): CompatResult {
  const reasons: CompatReason[] = [];
  const add = (code: string, message: string, ackCode: AckCode | null = null) =>
    reasons.push({ code, message, ackCode, acknowledged: ackCode !== null && input.ack.has(ackCode) });
  const b = input.backupMigrations;
  const l = input.liveMigrations;

  if (b.length === 0) add('unknown-schema', 'O backup não tem migrations registadas: não é possível provar a que esquema pertence.');
  if (input.backupUnfinished > 0)
    add('unfinished-migrations', `O backup tem ${input.backupUnfinished} migration(s) por concluir ou falhada(s).`);

  if (input.metadata) {
    if (!same(input.metadata.migrations, b)) {
      add(
        'metadata-mismatch',
        'Os metadados do backup não coincidem com as migrations do dump: o backup está inconsistente ou foi adulterado.',
      );
    }
  } else {
    add(
      'legacy',
      'Backup sem metadados de compatibilidade (anterior à 0.2.0): a compatibilidade foi apurada só pelo conteúdo do dump.',
      'legacy',
    );
  }

  if (b.length > 0) {
    if (l === null) {
      add(
        'empty-target',
        'A base de destino não tem a tabela de migrations (base vazia ou nova): o esquema de destino é desconhecido.',
        'empty-target',
      );
    } else if (!same(b, l)) {
      if (isStrictPrefix(l, b)) {
        add('newer-schema', 'O backup é de um esquema MAIS RECENTE que o da aplicação instalada. Atualize a aplicação antes de restaurar.');
      } else if (isStrictPrefix(b, l)) {
        add(
          'older-schema',
          `O backup é de um esquema mais antigo (${l.length - b.length} migration(s) em falta). O restauro não altera o esquema: a aplicação só funciona depois de aplicar as migrations (reinício da API). Só pelo procedimento de recuperação (recover.sh --allow-older-schema).`,
          'older-schema',
        );
      } else {
        add('diverged', 'O histórico de migrations do backup diverge do da base de destino: não são compatíveis.');
      }
    } else if (input.metadata) {
      // Esquema igual: a versão da aplicação só avisa, nunca prova compatibilidade por si.
      const cmp = compareVersions(input.metadata.appVersion, input.currentVersion);
      if (cmp === null) {
        // Decisão do proprietário (BKP-017): sem comparação SemVer, o restauro exige reconhecimento explícito.
        add(
          'version-unverified',
          `Não foi possível determinar a compatibilidade das versões: a do backup (${input.metadata.appVersion ?? 'não registada'}) e a instalada (${input.currentVersion ?? 'desconhecida'}) não são versões SemVer comparáveis.`,
          'unverified-version',
        );
      } else if (cmp > 0) {
        add(
          'newer-version',
          `O backup foi criado por uma versão mais recente (${input.metadata.appVersion}) que a instalada (${input.currentVersion}), embora com o mesmo esquema.`,
          'newer-version',
        );
      }
    }
  }

  const blocked = reasons.some((r) => !r.acknowledged);
  return { status: blocked ? 'blocked' : 'compatible', reasons };
}
