import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSheet } from '../../js/ocr.js';

test('[R12] reads a long ACR number and the name', () => {
  const r = parseSheet('Oakland Animal Services\nName: Pixel\nACR 1234567890123\nBreed: Domestic Shorthair');
  assert.equal(r.acr, '1234567890123');
  assert.equal(r.name, 'Pixel');
});

test('[R12] does not swallow the next line when it starts with a letter that looks like a digit', () => {
  assert.equal(parseSheet('ACR 1234567890123\nBreed: DSH').acr, '1234567890123');
});

test('[R12] tolerates separators and a missing space after ACR', () => {
  assert.equal(parseSheet('ACR-A0123456789').acr, 'A0123456789');
  assert.equal(parseSheet('ACR:  0012345678').acr, '0012345678');
  assert.equal(parseSheet('acr#9988776655').acr, '9988776655');
});

test('[R12] fixes letters the reader confuses with digits inside the number', () => {
  assert.equal(parseSheet('ACR 12O45l7890').acr, '1204517890');
});

test('[R12] falls back to a long standalone number when the ACR label is unreadable', () => {
  const r = parseSheet('A C 1234567890123 something');
  assert.equal(r.acr, '1234567890123');
});

test('[R12] returns empty values when nothing looks like an ACR number', () => {
  const r = parseSheet('Just some words, no numbers');
  assert.equal(r.acr, '');
  assert.equal(r.name, '');
  assert.deepEqual(r.candidates, []);
});

test('[R12] lists extra candidates when several numbers match', () => {
  const r = parseSheet('ACR 1111111111\nACR 2222222222');
  assert.deepEqual(r.candidates, ['1111111111', '2222222222']);
});

test('[R55] reads the sex when the sheet prints it', () => {
  for (const t of ['Sex: F', 'SEX F/S', 'Sex: SF', 'Gender: Female', 'Spayed Female', 'Sex FS']) assert.equal(parseSheet(t).sex, 'female', t);
  for (const t of ['Sex: M', 'Sex: M/N', 'Sex: MN', 'Neutered Male', 'gender - male']) assert.equal(parseSheet(t).sex, 'male', t);
});

test('[R55] leaves the sex blank when unclear', () => {
  for (const t of ['Name: Pixel', 'Sex: M F', 'Sex: M / F', 'Male   Female', 'Spayed/Neutered: Y', 'Sex:', 'Friendly']) assert.equal(parseSheet(t).sex, '', t);
});

test('[R12] never offers the microchip or a date as the ACR number', () => {
  const sheet = 'OAKLAND ANIMAL SERVICES ACR:\nSex: Male, Altered\nMicrochip: 941010000000001\nIntake Date: 8/30/2026 04:06 PM\nDate Printed: 12/17/2026';
  const r = parseSheet(sheet);
  assert.equal(r.acr, '');
  assert.equal(r.sex, 'male');
  assert.equal(parseSheet('941010000000001').acr, '');
  assert.equal(parseSheet('ACR: 90001\nMicrochip: 941010000000001').acr, '90001');
});

test('[R12] does not take lower-case noise after "Name" for the name', () => {
  assert.equal(parseSheet('Name: ee ie; mae').name, '');
});
