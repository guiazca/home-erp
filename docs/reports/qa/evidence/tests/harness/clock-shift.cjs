// Preload that moves "now" forward by QA_CLOCK_OFFSET_MS in every Node process
// of a test run, to find tests whose fixed dates expire. Explicit dates
// (new Date('2026-..')) are untouched; tests that install their own fake clock
// keep it. PostgreSQL now() is NOT moved, so integration results need care.
const Real = Date;
const offset = Number(process.env.QA_CLOCK_OFFSET_MS || 0);
if (offset) {
  class Shifted extends Real {
    constructor(...args) {
      if (args.length === 0) super(Real.now() + offset);
      else super(...args);
    }
    static now() {
      return Real.now() + offset;
    }
  }
  globalThis.Date = Shifted;
}
