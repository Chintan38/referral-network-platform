import { Injectable } from '@nestjs/common';

/**
 * A module's part of the DPDP data rights: export what it stores about a user, and erase it.
 * Modules register a handler at startup; the core calls every handler for GET /me/data-export
 * and POST /me/erase, so no module reads another module's tables.
 */
export interface PersonalDataHandler {
  moduleKey: string;
  /** JSON-serialisable data the module holds about the user. */
  export(userId: string): Promise<unknown>;
  /** Deletes or anonymises the user's data. Must be idempotent. */
  erase(userId: string): Promise<void>;
}

@Injectable()
export class PersonalDataRegistry {
  private readonly handlers = new Map<string, PersonalDataHandler>();

  register(handler: PersonalDataHandler): void {
    if (this.handlers.has(handler.moduleKey)) {
      throw new Error(`Personal data handler for "${handler.moduleKey}" is already registered`);
    }
    this.handlers.set(handler.moduleKey, handler);
  }

  async exportAll(userId: string): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {};
    for (const handler of this.handlers.values()) {
      result[handler.moduleKey] = await handler.export(userId);
    }
    return result;
  }

  async eraseAll(userId: string): Promise<void> {
    for (const handler of this.handlers.values()) await handler.erase(userId);
  }
}
