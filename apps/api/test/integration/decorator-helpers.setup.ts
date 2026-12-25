/**
 * Helpers de decoradores legados (os mesmos que o tsc emite), disponíveis como globais.
 * O transformador de `vitest.integration.config.ts` emite com `noEmitHelpers`: assim, cada
 * ficheiro de produção não traz cópias destes helpers, e a medição de cobertura não as conta.
 */
const g = globalThis as Record<string, unknown>;

g.__metadata = (k: unknown, v: unknown) => {
  if (typeof Reflect === 'object' && typeof (Reflect as { metadata?: unknown }).metadata === 'function') {
    return (Reflect as unknown as { metadata: (k: unknown, v: unknown) => unknown }).metadata(k, v);
  }
  // Failing here is explicit: a silent undefined drops type metadata and Nest injection breaks later, unclearly (L04-38).
  throw new Error('Reflect.metadata is missing: load reflect-metadata before the test helpers');
};

g.__param = (paramIndex: number, decorator: (target: unknown, key: unknown, index: number) => void) => (target: unknown, key: unknown) =>
  decorator(target, key, paramIndex);

g.__decorate = function (
  decorators: Array<(...args: unknown[]) => unknown>,
  target: object,
  key?: PropertyKey,
  desc?: PropertyDescriptor | null,
) {
  const c = arguments.length;
  let r: unknown = c < 3 ? target : desc === null ? (desc = Object.getOwnPropertyDescriptor(target, key!)) : desc;
  const reflect = Reflect as unknown as {
    decorate?: (...a: unknown[]) => unknown;
  };
  if (typeof Reflect === 'object' && typeof reflect.decorate === 'function') {
    r = reflect.decorate(decorators, target, key, desc);
  } else {
    for (let i = decorators.length - 1; i >= 0; i--) {
      const d = decorators[i];
      if (d) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    }
  }
  if (c > 3 && r) Object.defineProperty(target, key!, r as PropertyDescriptor);
  return r;
};
