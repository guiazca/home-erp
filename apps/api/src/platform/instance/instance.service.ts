import { BadRequestException, ForbiddenException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { installationLocale, isSupportedLocale, setActiveLocale, supportedLocales } from '../../shared/error-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { installationEvidence, markInstallation, storageDir } from './installation';
import { auditStamp } from '../audit/audit-event';

export interface InstanceView {
  registrationOpen: boolean;
  /** O utilizador autenticado é o administrador da INSTÂNCIA (não confundir com papéis de household). */
  isInstanceAdmin: boolean;
  /** Idioma da instalação (ADR-0048) e os que pode tomar. */
  language: string;
  supportedLanguages: readonly string[];
}

/** O que a entrada pública precisa: cadastro, se é o primeiro acesso, e o idioma para o ecrã. */
export interface PublicInstanceState {
  registrationOpen: boolean;
  /** Sem utilizadores: quem se cadastra é o administrador e escolhe o idioma. */
  firstAccess: boolean;
  language: string;
  supportedLanguages: readonly string[];
}

/**
 * Definições da instância: quem a administra, se o cadastro público está aberto e
 * o idioma da instalação. Vivem na base de dados (persistem a reinícios); a linha
 * única é criada pela migration.
 */
@Injectable()
export class InstanceService implements OnModuleInit {
  private readonly logger = new Logger(InstanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Lê o idioma da instalação antes de a API aceitar pedidos. Um valor sem catálogo
   * (dado fora da aplicação) falha o arranque: não se devolvem textos num idioma indefinido.
   */
  async onModuleInit(): Promise<void> {
    const { language } = await this.settings();
    if (!isSupportedLocale(language)) throw new Error(`installation language without catalog: ${String(language)}`);
    setActiveLocale(language);
  }

  async settings(client: Prisma.TransactionClient | PrismaService = this.prisma) {
    return client.instanceSettings.upsert({
      where: { id: 1 },
      // A new installation is closed to public registration (L01-18): the first access still
      // creates the administrator, and everyone else joins by invitation. Existing rows are never changed here.
      create: { id: 1, registrationOpen: false },
      update: {},
      select: { registrationOpen: true, adminUserId: true, language: true },
    });
  }

  async isAdmin(userId: string): Promise<boolean> {
    const s = await this.settings();
    return s.adminUserId !== null && s.adminUserId === userId;
  }

  async view(userId: string): Promise<InstanceView> {
    const s = await this.settings();
    return {
      registrationOpen: s.registrationOpen,
      isInstanceAdmin: s.adminUserId === userId,
      language: s.language,
      supportedLanguages: supportedLocales(),
    };
  }

  /** Estado público: sem utilizadores o cadastro está aberto (primeiro administrador), salvo numa instalação que perdeu a base. */
  async publicState(): Promise<PublicInstanceState> {
    const [s, users] = await Promise.all([this.settings(), this.prisma.user.count()]);
    const firstAccess = users === 0;
    const registrationOpen = firstAccess ? !(await this.lostDatabase()) : s.registrationOpen;
    return { registrationOpen, firstAccess, language: s.language, supportedLanguages: supportedLocales() };
  }

  async publicRegistrationOpen(): Promise<boolean> {
    return (await this.publicState()).registrationOpen;
  }

  /**
   * For a database without users: whether this installation already had data, so
   * that nobody may become its administrator. The startup check refuses first;
   * this covers a database emptied while the API runs. Production only: a
   * development database is reset at will. In doubt, it is lost.
   */
  async lostDatabase(): Promise<boolean> {
    if (process.env.NODE_ENV !== 'production') return false;
    try {
      return await installationEvidence(storageDir());
    } catch {
      return true;
    }
  }

  /** Writes the mark outside the database. A failure is logged: the account exists. */
  async recordInstallation(): Promise<void> {
    if (process.env.NODE_ENV !== 'production') return;
    try {
      await markInstallation(storageDir());
    } catch (error) {
      this.logger.error(`installation_mark_failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async setRegistration(actor: { userId: string; householdId: string }, open: boolean): Promise<InstanceView> {
    if (!(await this.isAdmin(actor.userId))) {
      throw new ForbiddenException({ messageCode: 'INSTANCE_ADMIN_ONLY_USERS' });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.instanceSettings.update({ where: { id: 1 }, data: { registrationOpen: open } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: actor.householdId,
          actorType: 'HUMAN',
          actorId: actor.userId,
          action: open ? 'instance.registration_opened' : 'instance.registration_closed',
          entityType: 'Instance',
          entityId: actor.householdId,
        },
      });
    });
    return this.view(actor.userId);
  }

  /**
   * Troca o idioma da instalação. Aplica-se aos textos construídos a partir daqui; os
   * textos já gravados (notas, títulos de alertas, motivos de anulação) não mudam.
   */
  async setLanguage(actor: { userId: string; householdId: string }, language: string): Promise<InstanceView> {
    if (!(await this.isAdmin(actor.userId))) {
      throw new ForbiddenException({ messageCode: 'INSTANCE_ADMIN_ONLY_LANGUAGE' });
    }
    if (!isSupportedLocale(language)) {
      throw new BadRequestException({ messageCode: 'INSTANCE_LANGUAGE_UNSUPPORTED' });
    }
    const previous = installationLocale();
    await this.prisma.$transaction(async (tx) => {
      await tx.instanceSettings.update({ where: { id: 1 }, data: { language } });
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: actor.householdId,
          actorType: 'HUMAN',
          actorId: actor.userId,
          action: 'instance.language_changed',
          entityType: 'Instance',
          entityId: actor.householdId,
        },
      });
    });
    // Só depois de gravar: se a transação falhar, o processo continua no idioma anterior.
    setActiveLocale(language);
    this.logger.log(`installation_language_changed: ${previous} -> ${language}`);
    return this.view(actor.userId);
  }
}
