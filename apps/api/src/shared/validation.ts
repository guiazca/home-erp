import { ValidateBy, ValidateIf, type ValidationOptions } from 'class-validator';
import { textOrCode } from '../http/error-catalog';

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

/**
 * The default message names the field and reads its text from the catalog
 * (packages/i18n, ADR-0036). The HTTP layer translates validation messages by
 * constraint, so this text is the fallback for any other consumer of class-validator.
 */
function rule(name: string, check: (value: unknown) => boolean, messageCode: string, options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name,
      validator: {
        validate: check,
        defaultMessage: (args) => textOrCode(messageCode, { field: args?.property ?? messageCode }),
      },
    },
    options,
  );
}

export const IsCivilDate = (options?: ValidationOptions): PropertyDecorator =>
  rule('isCivilDate', isCivilDate, 'VALIDATION_CIVIL_DATE', options);

export const IsCivilMonthOrDate = (options?: ValidationOptions): PropertyDecorator =>
  rule('isCivilMonthOrDate', isCivilMonthOrDate, 'VALIDATION_CIVIL_MONTH_OR_DATE', options);

export const IsCurrencyCode = (options?: ValidationOptions): PropertyDecorator =>
  rule('isCurrencyCode', isCurrencyCode, 'VALIDATION_CURRENCY_CODE', options);
