import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { extractTemplateVariables, type MessageChannel } from '@rnp/plugin-sdk';
import type { MessageTemplate } from '../../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import type { Db } from '../database/prisma.js';
import { ApiError } from '../http/api-error.js';
import type { RequestMeta } from '../http/request-meta.js';
import { ModuleRegistry } from '../modules/module-registry.service.js';
import { PRISMA } from '../tokens.js';

export interface TemplateUpdate {
  subject: string | null;
  bodyText: string;
  bodyHtml: string | null;
}

/** Message templates: defaults come from module manifests, Super Admins can customise them. */
@Injectable()
export class MessageTemplatesService {
  constructor(
    @Inject(PRISMA) private readonly db: Db,
    private readonly registry: ModuleRegistry,
    private readonly audit: AuditService,
  ) {}

  /** Template for the locale, falling back to English. */
  async resolve(key: string, channel: MessageChannel, locale: string): Promise<MessageTemplate> {
    const candidates = await this.db.messageTemplate.findMany({
      where: { key, channel, locale: { in: [...new Set([locale, 'en'])] } },
    });
    const template =
      candidates.find((t) => t.locale === locale) ?? candidates.find((t) => t.locale === 'en');
    if (!template) throw new Error(`Message template ${key}/${channel}/${locale} does not exist`);
    return template;
  }

  async list(): Promise<MessageTemplate[]> {
    return this.db.messageTemplate.findMany({
      orderBy: [{ moduleKey: 'asc' }, { key: 'asc' }, { channel: 'asc' }, { locale: 'asc' }],
    });
  }

  private async getOrThrow(id: string): Promise<MessageTemplate> {
    const template = await this.db.messageTemplate.findUnique({ where: { id } });
    if (!template)
      throw new ApiError(HttpStatus.NOT_FOUND, 'TEMPLATE_NOT_FOUND', 'Template not found');
    return template;
  }

  async update(
    id: string,
    input: TemplateUpdate,
    actorUserId: string,
    meta: Partial<RequestMeta> = {},
  ): Promise<MessageTemplate> {
    const template = await this.getOrThrow(id);
    if (template.channel === 'EMAIL' && !input.subject) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'TEMPLATE_INVALID',
        'Email templates need a subject',
      );
    }
    const allowed = template.variables as string[];
    const used = [
      ...extractTemplateVariables(input.subject ?? ''),
      ...extractTemplateVariables(input.bodyText),
      ...extractTemplateVariables(input.bodyHtml ?? ''),
    ];
    const unknown = [...new Set(used.filter((name) => !allowed.includes(name)))];
    if (unknown.length > 0) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'TEMPLATE_INVALID', 'Unknown template variables', {
        unknown,
        allowed,
      });
    }
    return this.db.$transaction(async (tx) => {
      const updated = await tx.messageTemplate.update({
        where: { id },
        data: { ...input, isCustomized: true, updatedById: actorUserId },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'template.updated',
          entityType: 'message_template',
          entityId: id,
          metadata: { key: template.key, channel: template.channel, locale: template.locale },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return updated;
    });
  }

  /** Restores the manifest default. */
  async reset(
    id: string,
    actorUserId: string,
    meta: Partial<RequestMeta> = {},
  ): Promise<MessageTemplate> {
    const template = await this.getOrThrow(id);
    const definition = this.registry
      .get(template.moduleKey)
      ?.messageTemplates.find(
        (t) =>
          t.key === template.key && t.channel === template.channel && t.locale === template.locale,
      );
    if (!definition) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        'TEMPLATE_HAS_NO_DEFAULT',
        'This template has no default text',
      );
    }
    return this.db.$transaction(async (tx) => {
      const updated = await tx.messageTemplate.update({
        where: { id },
        data: {
          subject: definition.subject ?? null,
          bodyText: definition.bodyText,
          bodyHtml: definition.bodyHtml ?? null,
          variables: definition.variables,
          isCustomized: false,
          updatedById: actorUserId,
        },
      });
      await this.audit.record(
        {
          actorUserId,
          action: 'template.reset',
          entityType: 'message_template',
          entityId: id,
          metadata: { key: template.key, channel: template.channel, locale: template.locale },
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
        tx,
      );
      return updated;
    });
  }
}
