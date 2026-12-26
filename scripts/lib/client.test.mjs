/**
 * The smoke checks compare JSON-serialised values. JSON.stringify maps undefined, NaN and null
 * to the same outcome, so a check on a missing field must not pass (QA-001 TST-010, senior review L11-23).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChecker } from './client.mjs';

function quietly(fn) {
  const log = console.log;
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.log = log;
  }
}

function checkOne(expected, actual) {
  const checker = createChecker('test');
  quietly(() => checker.check('case', expected, actual));
  return checker.failed() === 0;
}

test('equal values pass and different values fail', () => {
  assert.equal(checkOne('abc', 'abc'), true);
  assert.equal(checkOne(3, 3), true);
  assert.equal(checkOne(1, 2), false);
});

test('a missing actual value fails instead of matching a missing expectation', () => {
  assert.equal(checkOne('id-1', undefined), false);
  assert.equal(checkOne(undefined, undefined), false);
});

test('NaN does not pass as null', () => {
  assert.equal(checkOne(null, NaN), false);
  assert.equal(checkOne(NaN, NaN), false);
});

test('an undefined expectation is refused, not compared', () => {
  assert.equal(checkOne(undefined, 'x'), false);
});
