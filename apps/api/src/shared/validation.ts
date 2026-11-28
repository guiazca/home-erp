import { ValidateBy, ValidateIf, type ValidationOptions } from 'class-validator';

/**
 * For PATCH fields that may be omitted but never cleared. `@IsOptional()` also
 * skips validation for `null`, which then reaches the service and fails with a
 * 500; with this decorator `null` is validated and refused as a bad request.
 */
export const IsOptionalNotNull = (options?: ValidationOptions): PropertyDecorator =>
  ValidateIf((_object, value) => value !== undefined, options);

/**
 * A real civil date written as AAAA-MM-DD, and nothing else (QA-001 FIN-006,
 * DOM-009, DOM-010). `new Date` silently moves 30 February into March, and a time
 * of day with an offset moves a movement to another day or card statement.
 */
export function isCivilDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  // Up to 2999: near year 9999 the cycle and calendar arithmetic leaves the
  // range of a date and the request ended as a 500.
  const match = /^([12]\d{3})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** A month filter: AAAA-MM, or any real day of that month. */
export const isCivilMonthOrDate = (value: unknown): boolean =>
  typeof value === 'string' && isCivilDate(/^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value);

const currencies = new Set(Intl.supportedValuesOf('currency'));

/** An ISO 4217 code that exists, in any case. */
export const isCurrencyCode = (value: unknown): boolean => typeof value === 'string' && currencies.has(value.toUpperCase());

function rule(name: string, check: (value: unknown) => boolean, message: string, options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    { name, validator: { validate: check, defaultMessage: (args) => `${args?.property ?? 'campo'} ${message}` } },
    options,
  );
}

export const IsCivilDate = (options?: ValidationOptions): PropertyDecorator =>
  rule('isCivilDate', isCivilDate, 'tem de ser uma data que exista, no formato AAAA-MM-DD, sem hora', options);

export const IsCivilMonthOrDate = (options?: ValidationOptions): PropertyDecorator =>
  rule('isCivilMonthOrDate', isCivilMonthOrDate, 'tem de ser um mês (AAAA-MM) ou um dia que exista (AAAA-MM-DD)', options);

export const IsCurrencyCode = (options?: ValidationOptions): PropertyDecorator =>
  rule('isCurrencyCode', isCurrencyCode, 'tem de ser um código de moeda ISO 4217 que exista', options);
