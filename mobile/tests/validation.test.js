import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../src/lib/validation.js';

describe('form checks (mirror the server rules)', () => {
  test('Indian mobile numbers', () => {
    assert.equal(normalizeMobile('+91 98765 00011'), '9876500011');
    assert.equal(normalizeMobile('09876500011'), '9876500011');
    assert.ok(isMobile('98765 00011'));
    assert.equal(isMobile('5876500011'), false);
    assert.equal(isMobile('98765'), false);
  });

  test('emails and passwords', () => {
    assert.ok(isEmail('student@example.com'));
    assert.equal(isEmail('student@example'), false);
    assert.equal(passwordProblem('Demo@1234'), '');
    assert.match(passwordProblem('short1'), /at least 8/);
    assert.match(passwordProblem('onlyletters'), /number/);
    assert.match(passwordProblem('12345678'), /letter/);
  });

  test('runChecks collects field errors', () => {
    const errors = runChecks({ name: required('Name'), confirm: (v, all) => (v === all.password ? '' : 'Passwords do not match') }, { name: ' ', password: 'a', confirm: 'b' });
    assert.deepEqual(errors, { name: 'Name is required', confirm: 'Passwords do not match' });
  });
});
