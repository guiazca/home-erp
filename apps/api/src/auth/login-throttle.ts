/**
 * Limite de tentativas de login falhadas, por (IP, email), em memória.
 *
 * Trava ataques de força bruta sem bloquear o dono por causa de terceiros:
 * a chave inclui o IP, por isso alguém noutra máquina não consegue «trancar»
 * a conta legítima. Instância única (sem estado partilhado): suficiente para
 * um servidor doméstico; um segundo nó exigiria armazenamento partilhado.
 */
export class LoginThrottle {
  private readonly failures = new Map<string, number[]>();

  constructor(
    private readonly maxFailures = 8,
    private readonly windowMs = 10 * 60_000,
    private readonly maxKeys = 5000,
  ) {}

  private recent(key: string, now: number): number[] {
    const list = (this.failures.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.failures.set(key, list);
    else this.failures.delete(key);
    return list;
  }

  /** Segundos até poder voltar a tentar; 0 se não está bloqueado. */
  blockedFor(key: string, now = Date.now()): number {
    const list = this.recent(key, now);
    if (list.length < this.maxFailures) return 0;
    return Math.ceil((list[0]! + this.windowMs - now) / 1000);
  }

  recordFailure(key: string, now = Date.now()): void {
    if (this.failures.size >= this.maxKeys) this.failures.delete(this.failures.keys().next().value as string);
    this.failures.set(key, [...this.recent(key, now), now]);
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}
