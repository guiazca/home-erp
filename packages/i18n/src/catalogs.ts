import { DEFAULT_LOCALE, resources } from './index';
import { catalog as en } from './resources/en';
import { catalog as es } from './resources/es';
import { catalog as pl } from './resources/pl';

/**
 * Every catalogue, including the languages that are translated but not enabled
 * yet. It is a separate entry so that the web bundle carries only the languages
 * in `resources`; import a language there when it is enabled for users.
 */
export const catalogs = { [DEFAULT_LOCALE]: resources[DEFAULT_LOCALE], en, es, pl } as const;
