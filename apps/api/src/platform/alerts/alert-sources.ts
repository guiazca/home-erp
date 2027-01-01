import { Injectable } from '@nestjs/common';
import type { AlertSource } from './alert-source';

/** One source per application. Modules register theirs when they start; a second one for the same application is a bug. */
@Injectable()
export class AlertSources {
  private readonly byApp = new Map<string, AlertSource>();

  register(source: AlertSource): void {
    if (this.byApp.has(source.app)) throw new Error(`alert source already registered for app ${source.app}`);
    this.byApp.set(source.app, source);
  }

  all(): AlertSource[] {
    return [...this.byApp.values()];
  }
}
