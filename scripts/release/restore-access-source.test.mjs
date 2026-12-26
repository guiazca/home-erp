// L09-06 / L10-05: the access state a live restore reconciles comes only from the current
// database. When it cannot be read, the restore stops; a copy of an earlier restore never
// stands in for it, and the reconciliation never runs on empty files for an existing database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './packages.mjs';

const live = readFileSync(join(ROOT, 'deploy/scripts/restore-live.sh'), 'utf8');
const fn = live.slice(live.indexOf('recover_access_state() {'), live.indexOf('\nrecover_access_state\n'));

test('the access state is never taken from a _pre_restore_ copy', () => {
  assert.ok(fn.length > 0, 'recover_access_state exists');
  assert.doesNotMatch(fn, /pre_restore/);
  assert.doesNotMatch(fn, /source_db/);
});

test('an unreadable current access state stops the restore, with no empty-file fallback', () => {
  assert.match(fn, /die "não foi possível ler os acessos da base atual/);
  assert.doesNotMatch(
    fn,
    /: > "\$WORK\/cur_users\.csv"; : > "\$WORK\/cur_members\.csv"; : > "\$WORK\/cur_admin\.csv"\n\s*echo "\[restore-live\] AVISO/,
  );
});
