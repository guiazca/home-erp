// QA-001 BKP-008: the recovery from the host stops the API before anything else,
// and goes no further without proof that it stopped. The real recover.sh, with a
// `docker` that only records what it is asked and answers as told.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = path.resolve(__dirname, '../../../deploy/scripts/recover.sh');
const NAME = 'home-erp-20261122T030000Z';

function recover(behaviour: { stop?: number; ps?: number; stillRunning?: boolean } = {}, answer = `RESTAURAR ${NAME}`) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recover-'));
  const log = path.join(dir, 'calls.log');
  fs.writeFileSync(
    path.join(dir, 'docker'),
    `#!/usr/bin/env bash
echo "$*" | head -1 >> '${log}'
case " $* " in
  *" stop "*) exit ${behaviour.stop ?? 0} ;;
  *" ps "*) ${behaviour.stillRunning ? 'echo 0123456789ab' : ':'}; exit ${behaviour.ps ?? 0} ;;
esac
exit 0
`,
    { mode: 0o755 },
  );
  const r = spawnSync('bash', [SCRIPT, 'default', NAME], {
    input: `${answer}\n`,
    encoding: 'utf8',
    env: { PATH: `${dir}:${process.env.PATH}`, COMPOSE_PROJECT_NAME: 'home-erp-test-recover' },
  });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { status: r.status, output: r.stdout + r.stderr, calls };
}

const verb = (call: string): string => /compose\.prod\.yaml (\S+)/.exec(call)?.[1] ?? call;

describe('recover.sh', () => {
  it('stops the API, confirms it stopped, and only then runs the restore', () => {
    const r = recover();
    expect(r.status).toBe(0);
    expect(r.calls.map(verb)).toEqual(['stop', 'ps', 'run']);
    expect(r.calls[0]).toMatch(/^compose -p home-erp-test-recover -f compose\.prod\.yaml stop api$/);
    expect(r.calls[1]).toMatch(/ps -q .*--status running.* api$/);
    expect(r.output).toMatch(/up -d --wait/);
  });

  it.each([
    ['the API cannot be stopped', { stop: 1 }, ['stop']],
    ['it cannot be asked whether the API stopped', { ps: 1 }, ['stop', 'ps']],
    ['the API is still running', { stillRunning: true }, ['stop', 'ps']],
  ] as const)('does not run the restore when %s', (_name, behaviour, expected) => {
    const r = recover(behaviour);
    expect(r.status).not.toBe(0);
    expect(r.calls.map(verb)).toEqual(expected);
    expect(r.output).toMatch(/nada foi alterado/i);
    expect(r.output).toMatch(/up -d --wait/);
  });

  it('touches nothing without the typed confirmation, the API included', () => {
    const r = recover({}, 'sim');
    expect(r.status).not.toBe(0);
    expect(r.calls).toEqual([]);
  });
});
