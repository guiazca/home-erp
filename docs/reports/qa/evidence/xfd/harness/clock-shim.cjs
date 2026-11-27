// QA clock shim (node --require). FAKE_NOW_FILE holds an ISO instant; the process
// clock is set to it when the file changes and then keeps advancing normally.
const fs = require('node:fs');
const Real = Date;
const file = process.env.FAKE_NOW_FILE;
let seen = '', offset = 0, checked = 0;
function now() {
  if (file) {
    const t = Real.now();
    if (t - checked > 50) {
      checked = t;
      let v = '';
      try { v = fs.readFileSync(file, 'utf8').trim(); } catch {}
      if (v !== seen) {
        seen = v; offset = v ? Real.parse(v) - t : 0;
        process.stdout.write(`[clock-shim] pid=${process.pid} process now=${new Real(t + offset).toISOString()} (real ${new Real(t).toISOString()})\n`);
      }
    }
  }
  return Real.now() + offset;
}
class FakeDate extends Real {
  constructor(...a) { if (a.length === 0) super(now()); else super(...a); }
  static now() { return now(); }
  static [Symbol.hasInstance](x) { return Object.prototype.toString.call(x) === '[object Date]'; }
}
Object.defineProperty(FakeDate, 'name', { value: 'Date' });
globalThis.Date = FakeDate;
now();
