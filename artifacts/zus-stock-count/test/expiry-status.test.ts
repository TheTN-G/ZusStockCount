import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyExpiryDate } from '../src/lib/expiry-status';

const middayInMalaysia = new Date('2026-11-12T04:00:00.000Z');

test('expiry status treats a missing date as unrecorded', () => {
  assert.equal(classifyExpiryDate(null, middayInMalaysia), 'no_date');
  assert.equal(classifyExpiryDate('', middayInMalaysia), 'no_date');
});

test('expiry status marks dates before today as expired', () => {
  assert.equal(classifyExpiryDate('2026-11-11', middayInMalaysia), 'expired');
});

test('expiry status uses the SOPBox default three-day warning window', () => {
  assert.equal(classifyExpiryDate('2026-11-12', middayInMalaysia), 'soon');
  assert.equal(classifyExpiryDate('2026-11-15', middayInMalaysia), 'soon');
  assert.equal(classifyExpiryDate('2026-11-16', middayInMalaysia), 'ok');
});

test('expiry status uses the product warning window when supplied', () => {
  assert.equal(classifyExpiryDate('2026-11-19', middayInMalaysia, 7), 'soon');
  assert.equal(classifyExpiryDate('2026-11-20', middayInMalaysia, 7), 'ok');
});
