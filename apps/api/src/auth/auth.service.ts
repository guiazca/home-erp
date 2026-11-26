import {
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
  ConflictException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { InstanceService } from '../instance/instance.service';
import type { Prisma } from '@prisma/client';
import { InvitesService } from './invites.service';
import { newId } from '../shared/id';
import { loadConfig } from '../config/env';
import { DEFAULT_CATEGORIES } from './default-categories';
import { LoginThrottle } from './login-throttle';

/**
 * Autenticação interna com sessões. ADR-0009.
 *
 * Controlos aplicados:
 *   - Argon2id com parâmetros versionados.
 *   - Token de sessão opaco; a base de dados guarda apenas o HASH.
 *   - Expiração absoluta e por inatividade; revogação por sessão.
 *   - Mensagens que não revelam se uma conta existe.
 */

const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB — recomendação OWASP
  timeCost: 2,
  parallelism: 1,
};

export const CURRENT_HASH_VERSION = 1;

export interface AuthenticatedContext {
  userId: string;
  householdId: string;
  role: string;
  sessionId: string;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly config = loadConfig();
  private readonly throttle = new LoginThrottle();

  constructor(
    private readonly prisma: PrismaService,
    private readonly instance: InstanceService,
    private readonly invites: InvitesService,
  ) {}

  /**
   * Regista um utilizador e cria o seu household com as categorias por omissão.
   * Tudo numa única transação — ou existe um household utilizável, ou nada.
   */
  async register(input: {
    email: string;
    password: string;
    displayName: string;
    householdName?: string;
    baseCurrency?: string;
    /** Join the inviting household instead of creating one; works with registration closed. */
    inviteToken?: string;
  }, ipAddress?: string): Promise<{ userId: string; householdId: string }> {
    const email = input.email.trim().toLowerCase();

    if (input.password.length < 12) {
      throw new ConflictException('A palavra-passe tem de ter pelo menos 12 caracteres.');
    }

    const inviteKey = `invite|${ipAddress ?? 'unknown'}`;
    if (input.inviteToken) await this.invites.assertUsable(input.inviteToken, inviteKey);

    const passwordHash = await argon2.hash(input.password, ARGON2_OPTIONS);
    const userId = newId();
    let householdId = newId();

    const register = () => this.prisma.$transaction(async (tx) => {
      // Serializa TODOS os registos: sem isto, dois pedidos simultâneos numa
      // instância vazia veriam ambos «0 utilizadores» e o administrador da
      // instância seria decidido por sorte. O lock cai no fim da transação.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('home-erp:register'))`;

      const settings = await this.instance.settings(tx);
      const userCount = await tx.user.count();
      const firstUser = userCount === 0;
      if (input.inviteToken) {
        householdId = await this.joinByInvite(tx, { ...input, inviteToken: input.inviteToken }, email, userId, passwordHash);
        return;
      }
      if (!firstUser && !settings.registrationOpen) {
        // Mensagem neutra: não diz quem é o administrador.
        throw new ForbiddenException('O registo de novos utilizadores está fechado. Peça ao administrador da instância.');
      }

      // Numa aplicação familiar o registo é fechado; aqui é seguro ser
      // explícito. O login continua a não revelar existência de conta.
      if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new ConflictException('Já existe uma conta com este email.');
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
      if (firstUser) await tx.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: userId } });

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
          id: newId(),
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
      if (input.inviteToken && !(error instanceof ConflictException)) this.invites.release(inviteKey);
      throw error;
    }
    if (input.inviteToken) this.invites.release(inviteKey);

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
      throw new ConflictException('Já existe uma conta com este email.');
    }
    await tx.user.create({
      data: { id: userId, email, passwordHash, displayName: input.displayName, hashVersion: CURRENT_HASH_VERSION },
    });
    // Reuse the person without login the invitation points at, with all its history.
    let personId = invite.personId;
    if (personId && (await tx.householdMembership.count({ where: { personId } })) > 0) {
      throw new ConflictException('Essa pessoa já tem acesso à aplicação.');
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
    const throttleKey = `${meta.ipAddress ?? 'unknown'}|${normalized}`;
    // Counted now, before any await; a successful login clears it below.
    const wait = this.throttle.attempt(throttleKey);
    if (wait > 0) {
      throw new HttpException(
        `Demasiadas tentativas falhadas. Tente novamente dentro de ${Math.ceil(wait / 60)} minuto(s).`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const user = await this.prisma.user.findUnique({
      where: { email: normalized },
      include: { memberships: { take: 1, orderBy: { createdAt: 'asc' } } },
    });

    // Verificação em tempo constante mesmo quando o utilizador não existe,
    // para não revelar existência por diferença de tempo de resposta.
    const hashToVerify =
      user?.passwordHash ??
      '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$0000000000000000000000000000000000000000000';

    let valid = false;
    try {
      valid = await argon2.verify(hashToVerify, password);
    } catch {
      valid = false;
    }

    if (!user || !valid || !user.isActive) {
      // Mensagem única. Nunca "email não existe" ou "password errada".
      throw new UnauthorizedException('Credenciais inválidas.');
    }

    const membership = user.memberships[0];
    if (!membership) {
      throw new UnauthorizedException('Credenciais inválidas.');
    }
    this.throttle.clear(throttleKey);

    // Rehash transparente se os parâmetros mudaram.
    if (user.hashVersion !== CURRENT_HASH_VERSION) {
      const newHash = await argon2.hash(password, ARGON2_OPTIONS);
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash, hashVersion: CURRENT_HASH_VERSION },
      });
    }

    const { token, tokenHash } = generateSessionToken();
    const sessionId = newId();

    await this.prisma.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        tokenHash,
        userAgent: meta.userAgent?.slice(0, 255),
        ipAddress: meta.ipAddress,
        expiresAt: new Date(Date.now() + this.config.sessionMaxAgeMs),
      },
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
    const key = `confirm|${ipAddress ?? 'unknown'}|${userId}`;
    if (this.throttle.attempt(key) > 0) {
      throw new HttpException('Demasiadas tentativas falhadas. Tente mais tarde.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    let valid = false;
    try {
      valid = Boolean(user?.isActive) && (await argon2.verify(user!.passwordHash, password));
    } catch {
      valid = false;
    }
    if (valid) this.throttle.clear(key);
    return valid;
  }

  /** Valida um token de sessão. Devolve null em qualquer falha — fail-closed. */
  async validateSession(token: string): Promise<AuthenticatedContext | null> {
    if (!token || token.length < 32) return null;

    const tokenHash = hashToken(token);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: { include: { memberships: { take: 1, orderBy: { createdAt: 'asc' } } } },
      },
    });

    if (!session || session.revokedAt) return null;

    const now = Date.now();
    if (session.expiresAt.getTime() < now) return null;
    if (now - session.lastSeenAt.getTime() > this.config.sessionIdleMs) return null;
    if (!session.user.isActive) return null;

    const membership = session.user.memberships[0];
    if (!membership) return null;

    // Actualiza lastSeenAt no máximo uma vez por minuto, para não escrever a
    // cada pedido.
    if (now - session.lastSeenAt.getTime() > 60_000) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date() },
      });
    }

    return {
      userId: session.userId,
      householdId: membership.householdId,
      role: membership.role,
      sessionId: session.id,
    };
  }

  /** Membros do household (só nome e papel; nunca emails). Usado para rotular titulares. */
  async listMembers(
    householdId: string,
  ): Promise<{ membershipId: string; personId: string | null; displayName: string; role: string }[]> {
    const rows = await this.prisma.householdMembership.findMany({
      where: { householdId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, personId: true, role: true, user: { select: { displayName: true } } },
    });
    return rows.map((r) => ({ membershipId: r.id, personId: r.personId, displayName: r.user.displayName, role: r.role }));
  }

  async logout(sessionId: string): Promise<void> {
    await this.prisma.session
      .update({ where: { id: sessionId }, data: { revokedAt: new Date() } })
      .catch(() => undefined);
  }

  /** Revoga todas as sessões do utilizador — usado após alterações sensíveis. */
  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}

export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Comparação em tempo constante, para usos futuros de CSRF. */
export function safeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
