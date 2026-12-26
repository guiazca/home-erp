import ts from 'typescript';

/** What one comparison of a JSON value with a web type found. Paths are like `.cards[].balance`. */
export interface Findings {
  /** The answer does not fit the type: a missing field, another kind of value, an unknown literal. */
  errors: Set<string>;
  /** Fields the API sends that the web type does not declare. */
  extra: Set<string>;
  /** Fields the type declares. */
  declared: Set<string>;
  /** Declared fields that at least one sample carried with a value (not null). */
  seen: Set<string>;
}

export const newFindings = (): Findings => ({ errors: new Set(), extra: new Set(), declared: new Set(), seen: new Set() });

const merge = (into: Findings, from: Findings): void => {
  for (const key of ['errors', 'extra', 'declared', 'seen'] as const) from[key].forEach((v) => into[key].add(v));
};

const kindOf = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

export function conforms(checker: ts.TypeChecker, type: ts.Type, value: unknown, path: string, out: Findings, depth = 0): void {
  const mismatch = () => void out.errors.add(`${path || '.'}: got ${kindOf(value)}, the web expects ${checker.typeToString(type)}`);
  // `any` would pass anything, usually because an import of the web did not resolve.
  if (type.flags & ts.TypeFlags.Any) return void out.errors.add(`${path || '.'}: the web type is any`);
  if (depth > 12 || type.flags & ts.TypeFlags.Unknown) return;

  if (type.isUnion()) {
    let best: Findings | undefined;
    for (const member of type.types) {
      const attempt = newFindings();
      conforms(checker, member, value, path, attempt, depth + 1);
      if (!best || attempt.errors.size < best.errors.size || (!attempt.errors.size && attempt.extra.size < best.extra.size)) best = attempt;
      if (!attempt.errors.size && !attempt.extra.size) break;
    }
    if (best!.errors.size && !type.types.some((t) => t.flags & ts.TypeFlags.Object)) return mismatch();
    return merge(out, best!);
  }
  if (type.flags & ts.TypeFlags.Null) return value === null ? undefined : mismatch();
  if (type.flags & ts.TypeFlags.Undefined) return value === undefined ? undefined : mismatch();
  if (type.isStringLiteral() || type.isNumberLiteral()) return value === type.value ? undefined : mismatch();
  if (type.flags & ts.TypeFlags.BooleanLiteral) return String(value) === checker.typeToString(type) ? undefined : mismatch();
  // `string & {}` and the like: an intersection with a primitive is that primitive.
  if (type.flags & ts.TypeFlags.String) return typeof value === 'string' ? undefined : mismatch();
  if (type.flags & ts.TypeFlags.Number) return typeof value === 'number' ? undefined : mismatch();
  if (type.flags & ts.TypeFlags.Boolean) return typeof value === 'boolean' ? undefined : mismatch();

  if (checker.isArrayType(type)) {
    if (!Array.isArray(value)) return mismatch();
    const element = checker.getTypeArguments(type as ts.TypeReference)[0]!;
    for (const item of value) conforms(checker, element, item, `${path}[]`, out, depth + 1);
    return;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return mismatch();

  const record = value as Record<string, unknown>;
  const properties = checker.getPropertiesOfType(type);
  const index = checker.getIndexTypeOfType(type, ts.IndexKind.String);
  if (index) {
    for (const [key, item] of Object.entries(record))
      if (!properties.some((p) => p.name === key)) conforms(checker, index, item, `${path}{}`, out, depth + 1);
  } else {
    for (const key of Object.keys(record)) if (!properties.some((p) => p.name === key)) out.extra.add(`${path}.${key}`);
  }
  for (const property of properties) {
    const at = `${path}.${property.name}`;
    const item = record[property.name];
    out.declared.add(at);
    if (item === undefined) {
      if (!(property.flags & ts.SymbolFlags.Optional)) out.errors.add(`${at}: missing`);
      continue;
    }
    if (item !== null) out.seen.add(at);
    conforms(checker, checker.getTypeOfSymbol(property), item, at, out, depth + 1);
  }
}
