// QA-001 domain auditor: controlled clock for ONE Node process (never the system clock).
// CLOCK_FILE holds an ISO instant; "now" = that instant + real time elapsed since the file was written.
// Empty/missing file = real clock. Loaded with `node --require`.
const fs = require('node:fs');
const RealDate = Date;
const file = process.env.CLOCK_FILE;
function offset() {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    if (!text) return 0;
    return RealDate.parse(text) - fs.statSync(file).mtimeMs;
  } catch { return 0; }
}
const now = () => Math.round(RealDate.now() + offset());
class FakeDate extends RealDate {
  constructor(...args) { if (args.length === 0) super(now()); else super(...args); }
  static now() { return now(); }
}
global.Date = FakeDate;
process.stderr.write(`[fake-clock] active, file=${file}, now=${new Date().toISOString()}, TZ=${process.env.TZ}, offsetMin=${new RealDate().getTimezoneOffset()}\n`);
