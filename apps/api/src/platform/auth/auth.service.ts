import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { summarizeDevice, type DeviceSummary } from './session-device';
import { isSupportedLocale, setActiveLocale } from '../../shared/error-catalog';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from '../instance/instance.service';
import type { Prisma } from '@prisma/client';
import { InvitesService } from './invites.service';
import { newId } from '../../shared/id';
import { sha256Hex } from '../../shared/hash';
import { loadConfig } from '../config/env';
import { DEFAULT_CATEGORIES } from './default-categories';
import { CredentialThrottle } from './credential-throttle';
import { lockResetsOf } from './password-reset';
import { revokeUserGrants } from '../oauth/revoke-user-grants';
import { CURRENT_HASH_VERSION, MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from './passwords';
import { auditStamp } from '../audit/audit-event';

/**
 * Autenticação interna com sessões. ADR-0009.
 *
 * Controlos aplicados:
 *   - Argon2id com parâmetros versionados.
 *   - Token de sessão opaco; a base de dados guarda apenas o HASH.
 *   - Expiração absoluta e por inatividade; revogação por sessão.
 *   - Mensagens que não revelam se uma conta existe.
 */

/**
 * The household a user works in: the oldest membership whose access was not
 * withdrawn. Read on every request, so a change of role or a revocation applies
 * to the next one.
 */
const ACTIVE_MEMBERSHIP = { where: { revokedAt: null }, take: 1, orderBy: { createdAt: 'asc' } } as const;
/** Every active membership: a read-only credential picks its own household from these. */
const ALL_ACTIVE_MEMBERSHIPS = { where: { revokedAt: null }, orderBy: { createdAt: 'asc' } } as const;

export interface AuthenticatedContext {
  userId: string;
  householdId: string;
  role: string;
  sessionId: string;
  /** Idioma escolhido pela pessoa (ADR-0064); null: usa o da instalação. */
  language?: string | null;
  /** Pessoa ligada ao membro (ADR-0050). Usada para ver contas de que é titular. */
  personId?: string | null;
  /** Credencial de API só de leitura (ADR-0034). Ausente nas sessões do browser. */
  apiReadOnly?: boolean;
  /** Credencial de leitura que também pode submeter à pilha de documentos (ADR-0037). */
  apiSubmitInbox?: boolean;
  /** Credencial de leitura que também pode gravar preços no histórico (ADR-0056). */
  apiPriceWrite?: boolean;
  /** Credencial que só abre as tarefas da família (ADR-0065). */
  apiFamilyTasks?: boolean;
}

/**
 * D-02 (owner decision, 25/12): a registration whose e-mail already has an account gets the
 * same generic refusal as any other, so the answer does not reveal which addresses exist.
 * It is still counted as a failed attempt by the throttle (see `register`).
 */
const EMAIL_TAKEN_REFUSAL = 'AUTH_REGISTRATION_FAILED';
const emailTakenRefusal = (): BadRequestException => new BadRequestException({ messageCode: EMAIL_TAKEN_REFUSAL });
const isEmailTakenRefusal = (error: unknown): boolean =>
  error instanceof BadRequestException && (error.getResponse() as { messageCode?: unknown }).messageCode === EMAIL_TAKEN_REFUSAL;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly config = loadConfig();

  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
    private readonly invites: InvitesService,
    private readonly throttle: CredentialThrottle,
  ) {}

  /**
   * Why a registration without an invitation is refused now, as the messageCode of the
   * refusal; null when it is not. Neutral: it does not say who the administrator is.
   */
  private async refusal(client: PrismaService): Promise<string | null> {
    const settings = await this.instance.settings(client);
    if ((await client.user.count()) === 0) return (await this.instance.lostDatabase()) ? 'AUTH_REGISTRATION_DATABASE_LOST' : null;
    return settings.registrationOpen ? null : 'AUTH_REGISTRATION_CLOSED';
  }

  /**
   * Regista um utilizador e cria o seu household com as categorias por omissão.
   * Tudo numa única transação — ou existe um household utilizável, ou nada.
   */
  async register(
    input: {
      email: string;
      password: string;
      displayName: string;
      householdName?: string;
      baseCurrency?: string;
      /** Join the inviting household instead of creating one; works with registration closed. */
      inviteToken?: string;
      /** Idioma da instalação (ADR-0048): só no primeiro acesso, quando quem se cadastra é o administrador. */
      language?: string;
    },
    ipAddress?: string,
  ): Promise<{ userId: string; householdId: string }> {
    const email = input.email.trim().toLowerCase();

    if (input.password.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestException({ messageCode: 'AUTH_PASSWORD_TOO_SHORT', messageParams: { min: MIN_PASSWORD_LENGTH } });
    }
    if (input.language !== undefined && !isSupportedLocale(input.language)) {
      throw new BadRequestException({ messageCode: 'INSTANCE_LANGUAGE_UNSUPPORTED' });
    }
    // Set by the transaction only when this registration is the first access.
    let chosenLanguage: string | undefined;

    // Counted before anything is awaited: with an invitation as a guess at a
    // token, without one so that addresses cannot be probed without limit.
    const attempt = input.inviteToken
      ? await this.invites.assertUsable(input.inviteToken, ipAddress)
      : await this.throttle.begin(ipAddress, 'register');
    // Refused before the expensive hash. Checked again inside the transaction.
    const refused = input.inviteToken ? null : await this.refusal(this.prisma);
    if (refused) {
      // Refused before any secret is checked: nothing was learnt, so the attempt is not counted
      // against the address, which login shares (senior review, 02 L1-01).
      // Without an invitation the attempt is always the address's own (begin above).
      await attempt.cancelled();
      throw new ForbiddenException({ messageCode: refused });
    }

    const passwordHash = await hashPassword(input.password);
    const userId = newId();
    let householdId = newId();

    const register = () =>
      this.prisma.$transaction(async (tx) => {
        // Serializa TODOS os registos: sem isto, dois pedidos simultâneos numa
        // instância vazia veriam ambos «0 utilizadores» e o administrador da
        // instância seria decidido por sorte. O lock cai no fim da transação.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('home-erp:register'))`;

        const settings = await this.instance.settings(tx);
        const userCount = await tx.user.count();
        const firstUser = userCount === 0;
        if (input.language !== undefined && !firstUser) {
          throw new BadRequestException({ messageCode: 'INSTANCE_LANGUAGE_ONLY_FIRST_ACCESS' });
        }
        // Before the invitation too: one left over in an emptied database would let
        // its holder in, and registration would then read as open again.
        if (firstUser && (await this.instance.lostDatabase()))
          throw new ForbiddenException({ messageCode: 'AUTH_REGISTRATION_DATABASE_LOST' });
        if (input.inviteToken) {
          householdId = await this.joinByInvite(tx, { ...input, inviteToken: input.inviteToken }, email, userId, passwordHash);
          return;
        }
        if (!firstUser && !settings.registrationOpen) {
          throw new ForbiddenException({ messageCode: 'AUTH_REGISTRATION_CLOSED' });
        }

        // Numa aplicação familiar o registo é fechado; aqui é seguro ser
        // explícito. O login continua a não revelar existência de conta.
        if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
          throw emailTakenRefusal();
        }

        await tx.user.create({
          data: {
            id: userId,
            email,
            passwordHash,
            displayName: input.displayName,
            hashVersion: CURRENT_HASH_VERSION,
          },
        });
        // O primeiro utilizador é o administrador da instância (atribuído sob o lock).
        if (firstUser) {
          const language = input.language ?? settings.language;
          await tx.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: userId, language } });
          chosenLanguage = language;
        }

        await tx.household.create({
          data: {
            id: householdId,
            name: input.householdName ?? `Casa de ${input.displayName}`,
            baseCurrency: (input.baseCurrency ?? 'EUR').toUpperCase(),
          },
        });

        const personId = newId();
        await tx.person.create({ data: { id: personId, householdId, displayName: input.displayName } });
        await tx.householdMembership.create({
          data: { id: newId(), householdId, userId, role: 'OWNER', personId },
        });

        // Categorias por omissão, com subcategorias.
        for (const group of DEFAULT_CATEGORIES) {
          const parentId = newId();
          await tx.category.create({
            data: {
              id: parentId,
              householdId,
              name: group.name,
              type: group.type,
              icon: group.icon,
              sortOrder: group.sortOrder,
            },
          });
          for (const [index, child] of group.children.entries()) {
            await tx.category.create({
              data: {
                id: newId(),
                householdId,
                parentId,
                name: child,
                type: group.type,
                sortOrder: index,
              },
            });
          }
        }

        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId,
            actorType: 'HUMAN',
            actorId: userId,
            action: 'household.created',
            entityType: 'Household',
            entityId: householdId,
          },
        });
      });
    try {
      await register();
    } catch (error) {
      // With a valid invitation, "this e-mail already has an account" would let its
      // holder test addresses one by one: that answer stays counted as a failure.
      // A taken email counts, with or without an invitation; other failures do not.
      if (!isEmailTakenRefusal(error)) await attempt.cancelled();
      throw error;
    }
    // Only after the transaction commits: a failed first access leaves the language as it was.
    if (chosenLanguage) setActiveLocale(chosenLanguage);
    // Creating an account releases only itself: it never clears earlier probes.
    if (input.inviteToken) await attempt.succeeded();
    else await attempt.cancelled();

    await this.instance.recordInstallation();
    this.logger.log(JSON.stringify({ msg: 'user_registered', userId, householdId }));
    return { userId, householdId };
  }

  /** Creates the account inside the inviting household. No new household or categories. */
  private async joinByInvite(
    tx: Prisma.TransactionClient,
    input: { inviteToken: string; displayName: string },
    email: string,
    userId: string,
    passwordHash: string,
  ): Promise<string> {
    // The invitation is checked first: without a valid one, nothing is revealed
    // about which e-mail addresses have accounts.
    const invite = await this.invites.claim(tx, input.inviteToken, email, userId);
    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
      throw emailTakenRefusal();
    }
    await tx.user.create({
      data: { id: userId, email, passwordHash, displayName: input.displayName, hashVersion: CURRENT_HASH_VERSION },
    });
    // Reuse the person without login the invitation points at, with all its history.
    let personId = invite.personId;
    if (personId && (await tx.householdMembership.count({ where: { personId } })) > 0) {
      throw new ConflictException({ messageCode: 'AUTH_PERSON_ALREADY_HAS_ACCESS' });
    }
    if (!personId) {
      personId = newId();
      await tx.person.create({ data: { id: personId, householdId: invite.householdId, displayName: input.displayName } });
    }
    await tx.householdMembership.create({
      data: { id: newId(), householdId: invite.householdId, userId, role: invite.role, personId },
    });
    return invite.householdId;
  }

  /**
   * Autentica e cria uma sessão. Devolve o token OPACO, que só existe aqui e no
   * cookie do cliente — a base de dados guarda apenas o seu hash.
   */
  async login(
    email: string,
    password: string,
    meta: { userAgent?: string; ipAddress?: string },
  ): Promise<{ token: string; context: AuthenticatedContext }> {
    const normalized = email.trim().toLowerCase();
    // Counted now, before any await; a successful login uncounts it below.
    const attempt = await this.throttle.begin(meta.ipAddress, `login|${normalized}`);
    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
      include: { memberships: ACTIVE_MEMBERSHIP },
    });

    // Verificação em tempo constante mesmo quando o utilizador não existe,
    // para não revelar existência por diferença de tempo de resposta.
    const hashToVerify =
      user?.passwordHash ?? '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$0000000000000000000000000000000000000000000';

    const valid = await verifyPassword(hashToVerify, password);

    if (!user || !valid || !user.isActive) {
      // Mensagem única. Nunca "email não existe" ou "password errada".
      throw new UnauthorizedException({ messageCode: 'AUTH_INVALID_CREDENTIALS' });
    }

    const membership = user.memberships[0];
    if (!membership) {
      throw new UnauthorizedException({ messageCode: 'AUTH_INVALID_CREDENTIALS' });
    }
    await attempt.succeeded();

    // Rehash transparente se os parâmetros mudaram.
    const rehashed = user.hashVersion !== CURRENT_HASH_VERSION ? await hashPassword(password) : null;

    const { token, tokenHash } = generateSessionToken();
    const sessionId = newId();

    await this.prisma.$transaction(async (tx) => {
      // D-08 (owner decision, 25/12): the same per-user lock that withdrawing access takes
      // (MembersService.revoke), taken first and held to the commit. Without it a withdrawal
      // that commits between the read below and this session's insert is not seen here, and
      // its sessions-ended sweep does not see the new session either.
      await lockResetsOf(tx, user.id);
      // The password was verified outside this transaction. Under the row lock, a
      // change, recovery or withdrawal made meanwhile has already committed or
      // will end this session too: no session outlives the password that made it.
      await tx.$queryRaw`SELECT id FROM core.users WHERE id = ${user.id}::uuid FOR UPDATE`;
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: { passwordHash: true, isActive: true, memberships: ACTIVE_MEMBERSHIP },
      });
      if (!current || !current.isActive || current.passwordHash !== user.passwordHash || current.memberships.length === 0) {
        throw new UnauthorizedException({ messageCode: 'AUTH_INVALID_CREDENTIALS' });
      }
      if (rehashed) {
        await tx.user.update({ where: { id: user.id }, data: { passwordHash: rehashed, hashVersion: CURRENT_HASH_VERSION } });
      }
      await tx.session.create({
        data: {
          id: sessionId,
          userId: user.id,
          tokenHash,
          userAgent: meta.userAgent?.slice(0, 255),
          ipAddress: meta.ipAddress,
          expiresAt: new Date(Date.now() + this.config.sessionMaxAgeMs),
        },
      });
    });

    return {
      token,
      context: {
        userId: user.id,
        householdId: membership.householdId,
        role: membership.role,
        sessionId,
      },
    };
  }

  /**
   * Reconfirma a palavra-passe do utilizador autenticado antes de uma ação
   * destrutiva (restauro). Partilha o limite de tentativas do login.
   */
  async confirmPassword(userId: string, password: string, ipAddress?: string): Promise<boolean> {
    const attempt = await this.throttle.begin(ipAddress, `confirm|${userId}`);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    const valid = user !== null && user.isActive && (await verifyPassword(user.passwordHash, password));
    if (valid) await attempt.succeeded();
    return valid;
  }

  /** Valida um token de sessão. Devolve null em qualquer falha — fail-closed. */
  async validateSession(token: string): Promise<AuthenticatedContext | null> {
    if (!token || token.length < 32) return null;

    const tokenHash = hashToken(token);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: { include: { memberships: ALL_ACTIVE_MEMBERSHIPS } },
      },
    });

    if (!session || session.revokedAt) return null;

    const now = Date.now();
    if (session.expiresAt.getTime() < now) return null;
    // A family tasks key may rest for a holiday: it opens only the tasks, and still ends at expiresAt (ADR-0065).
    const mayRest = session.apiReadOnly && session.apiFamilyTasks;
    if (!mayRest && now - session.lastSeenAt.getTime() > this.config.sessionIdleMs) return null;
    if (!session.user.isActive) return null;

    // A read-only credential belongs to the household it was issued for (ADR-0034).
    // Without it, or once that membership is gone, the credential is refused.
    const membership = session.apiReadOnly
      ? session.user.memberships.find((m) => m.householdId === session.apiHouseholdId)
      : session.user.memberships[0];
    if (!membership) return null;

    // Actualiza lastSeenAt no máximo uma vez por minuto, para não escrever a
    // cada pedido.
    if (now - session.lastSeenAt.getTime() > 60_000) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date() },
      });
    }

    // The person's own language (ADR-0064); null: the installation's is used.
    const preference = await this.prisma.userPreference.findUnique({
      where: { userId: session.userId },
      select: { language: true },
    });

    return {
      userId: session.userId,
      language: preference?.language ?? null,
      householdId: membership.householdId,
      role: membership.role,
      personId: membership.personId ?? null,
      sessionId: session.id,
      ...(session.apiReadOnly ? { apiReadOnly: true } : {}),
      ...(session.apiReadOnly && session.apiSubmitInbox ? { apiSubmitInbox: true } : {}),
      ...(session.apiReadOnly && session.apiPriceWrite ? { apiPriceWrite: true } : {}),
      ...(session.apiReadOnly && session.apiFamilyTasks ? { apiFamilyTasks: true } : {}),
    };
  }

  /** Membros do household (só nome e papel; nunca emails). Usado para rotular titulares. */
  async listMembers(householdId: string): Promise<{ membershipId: string; personId: string | null; displayName: string; role: string }[]> {
    const rows = await this.prisma.householdMembership.findMany({
      where: { householdId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, personId: true, role: true, user: { select: { displayName: true } } },
    });
    return rows.map((r) => ({ membershipId: r.id, personId: r.personId, displayName: r.user.displayName, role: r.role }));
  }

  /**
   * Ends the session. If the revocation cannot be stored, it throws: a copy of the
   * cookie would still open the session, so the client must never read it as a logout.
   */
  async logout(sessionId: string): Promise<void> {
    try {
      await this.prisma.session.updateMany({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    } catch {
      // Logged without the database error: it can carry query values.
      this.logger.error(JSON.stringify({ msg: 'session_revoke_failed', sessionId }));
      throw new ServiceUnavailableException({ messageCode: 'AUTH_LOGOUT_FAILED' });
    }
  }

  /**
   * The person's own live browser sessions, one per device (D-10). Read-only API
   * credentials and OAuth tokens are not listed here: they are not devices. The
   * list never carries a token, an address or the raw user agent.
   */
  async listSessions(userId: string, currentSessionId: string, now: Date = new Date()): Promise<SessionListItem[]> {
    const rows = await this.prisma.session.findMany({
      where: {
        userId,
        apiReadOnly: false,
        revokedAt: null,
        expiresAt: { gt: now },
        lastSeenAt: { gt: new Date(now.getTime() - this.config.sessionIdleMs) },
      },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true, userAgent: true, createdAt: true, lastSeenAt: true },
    });
    return rows.map((row) => ({
      id: row.id,
      device: summarizeDevice(row.userAgent),
      createdAt: row.createdAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      current: row.id === currentSessionId,
    }));
  }

  /**
   * Ends one of the person's own browser sessions (D-10). Another person's session is
   * "not found" from here, so ids cannot be probed. Ending the current session is the
   * same as logging out, so the caller must confirm it explicitly.
   */
  async revokeSession(userId: string, sessionId: string, currentSessionId: string, confirmCurrent: boolean): Promise<void> {
    const target = await this.prisma.session.findFirst({
      where: { id: sessionId, userId, apiReadOnly: false, revokedAt: null },
      select: { id: true },
    });
    if (!target) throw new NotFoundException({ messageCode: 'AUTH_SESSION_NOT_FOUND' });
    if (sessionId === currentSessionId && !confirmCurrent) {
      throw new ConflictException({ messageCode: 'AUTH_SESSION_CURRENT_CONFIRM' });
    }
    try {
      await this.prisma.session.updateMany({
        where: { id: sessionId, userId, apiReadOnly: false, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      // Logged without the database error: it can carry query values.
      this.logger.error(JSON.stringify({ msg: 'session_revoke_failed', sessionId }));
      throw new ServiceUnavailableException({ messageCode: 'AUTH_SESSION_REVOKE_FAILED' });
    }
  }

  /** Revoga todas as sessões do utilizador e as concessões OAuth (ADR-0051 §7), após alterações sensíveis. */
  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await revokeUserGrants(tx, userId, { reason: 'sessions-revoked' });
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }
}

/** One device in the sessions list (D-10). No token, address or raw user agent. */
export interface SessionListItem {
  id: string;
  device: DeviceSummary;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return sha256Hex(token);
}
