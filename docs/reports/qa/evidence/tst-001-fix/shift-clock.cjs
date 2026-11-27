// Coordinator's preload: moves "now" to noon UTC of QA_TODAY in every node process that loads it.
const target = process.env.QA_TODAY;
if (target) {
  const Real = Date; const offset = Real.parse(`${target}T12:00:00Z`) - Real.now();
  class Shifted extends Real {
    constructor(...a) { if (a.length === 0) super(Real.now() + offset); else super(...a); }
    static now() { return Real.now() + offset; }
  }
  globalThis.Date = Shifted;
  if (process.send || !require('node:worker_threads').isMainThread) require('node:fs').appendFileSync(process.env.QA_PROOF, `worker pid ${process.pid} sees ${new Shifted().toISOString().slice(0, 10)}\n`);
}
