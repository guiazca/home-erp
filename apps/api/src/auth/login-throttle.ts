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

  /**
   * Counts an attempt BEFORE it is checked, in one synchronous step. Checking
   * first and recording after an await let any number of simultaneous guesses
   * through. Returns 0 when the attempt may go ahead (it is already counted as a
   * failure: `clear` or `release` it on success), or the seconds still blocked.
   */
  attempt(key: string, now = Date.now()): number {
    const wait = this.blockedFor(key, now);
    if (wait === 0) this.recordFailure(key, now);
    return wait;
  }

  /** Takes back one counted attempt that turned out not to be a failure. */
  release(key: string): void {
    const list = this.failures.get(key);
    if (!list) return;
    list.pop();
    if (list.length === 0) this.failures.delete(key);
  }

  recordFailure(key: string, now = Date.now()): void {
    if (!this.failures.has(key) && this.failures.size >= this.maxKeys) this.evict(now);
    this.failures.set(key, [...this.recent(key, now), now]);
  }

  get size(): number {
    return this.failures.size;
  }

  /**
   * Makes room by forgetting the key with the fewest failures (the oldest among
   * equals). Forgetting simply the oldest let a flood of other e-mails release a
   * blocked account.
   */
  private evict(now: number): void {
    let victim: string | undefined;
    let fewest = Number.POSITIVE_INFINITY;
    for (const [key, list] of this.failures) {
      const count = list.filter((t) => now - t < this.windowMs).length;
      if (count < fewest) {
        victim = key;
        fewest = count;
        if (count <= 1) break;
      }
    }
    if (victim !== undefined) this.failures.delete(victim);
  }

  clear(key: string): void {
    this.failures.delete(key);
  }
}
