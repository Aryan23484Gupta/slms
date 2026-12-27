import test from 'node:test';
import assert from 'node:assert/strict';
import { dayInputToKey, formatDayInput, joiningDateProblem, keyToDayInput } from '../src/lib/dayInput.js';
import { idNumberProblem } from '../src/lib/validation.js';

test('dates typed as DD/MM/YYYY get their slashes and become day keys', () => {
  assert.equal(formatDayInput('0'), '0');
  assert.equal(formatDayInput('0104'), '01/04');
  assert.equal(formatDayInput('01042024'), '01/04/2024');
  assert.equal(formatDayInput('01/04/20249'), '01/04/2024');
  assert.equal(dayInputToKey('01/04/2024'), '2024-04-01');
  assert.equal(dayInputToKey('31/02/2024'), null);
  assert.equal(dayInputToKey('01/04/24'), null);
  assert.equal(keyToDayInput('2024-04-01'), '01/04/2024');
});

test('a joining date must be a real day, not in the future', () => {
  assert.equal(joiningDateProblem('27/12/2026', '2026-12-27'), '');
  assert.match(joiningDateProblem('28/12/2026', '2026-12-27'), /future/);
  assert.match(joiningDateProblem('31/12/1999', '2026-12-27'), /2000/);
  assert.match(joiningDateProblem('', '2026-12-27'), /DD\/MM\/YYYY/);
});

test('ID numbers are optional and checked against their type', () => {
  assert.equal(idNumberProblem('aadhaar', ''), '');
  assert.equal(idNumberProblem('aadhaar', '1234 5678 9012'), '');
  assert.equal(idNumberProblem('aadhaar', '9012'), '');
  assert.notEqual(idNumberProblem('aadhaar', '12345'), '');
  assert.equal(idNumberProblem('pan', 'abcde1234f'), '');
  assert.notEqual(idNumberProblem('pan', '1234567890'), '');
  assert.equal(idNumberProblem('college', 'ROLL-7'), '');
});
