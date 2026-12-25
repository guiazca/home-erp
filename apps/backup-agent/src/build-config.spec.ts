import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// The production build must not emit test code: `dist/` is what ships. This asks the
// TypeScript compiler which files the build config would compile, the same way tsc does.
describe('build configuration', () => {
  it('compiles no spec or integration test into dist/', () => {
    const configPath = path.resolve(__dirname, '../tsconfig.build.json');
    const read = ts.readConfigFile(configPath, (file) => readFileSync(file, 'utf8'));
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, path.dirname(configPath));
    const testFiles = parsed.fileNames.filter((file) => /\.(spec|itest)\.ts$/.test(file));
    expect(testFiles).toEqual([]);
    expect(parsed.fileNames.length).toBeGreaterThan(0);
  });
});
