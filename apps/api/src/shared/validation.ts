import { ValidateIf, type ValidationOptions } from 'class-validator';

/**
 * For PATCH fields that may be omitted but never cleared. `@IsOptional()` also
 * skips validation for `null`, which then reaches the service and fails with a
 * 500; with this decorator `null` is validated and refused as a bad request.
 */
export const IsOptionalNotNull = (options?: ValidationOptions): PropertyDecorator =>
  ValidateIf((_object, value) => value !== undefined, options);
