/** Unit tests for typed signatures. The app's TypeScript is compiled on the fly. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../ctpat-inspection/node_modules/typescript');

const source = fs.readFileSync(path.join(__dirname, '../../ctpat-inspection/app/models/signatureText.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const moduleExports = {};
new Function('exports', compiled)(moduleExports);
const { encodeSignatureText, decodeSignatureText, normalizeSignatureText, validateSignatureText } = moduleExports;

test('names survive being stored, accents included', () => {
  for (const name of ['Maria Gonzalez', 'José Núñez', 'François Müller', 'JG', '100% Ok', 'Łukasz']) {
    const stored = encodeSignatureText(name);
    assert.equal(stored, Buffer.from(name, 'utf8').toString('base64'), name);
    assert.equal(decodeSignatureText(stored), name);
  }
});

test('accented signatures saved on phones by older versions are readable', () => {
  for (const name of ['José Núñez', 'Müller', 'Maria Gonzalez']) assert.equal(decodeSignatureText(btoa(name)), name);
});

test('line breaks, extra spaces and split accents are tidied', () => {
  assert.equal(normalizeSignatureText('  Jose\u0301 \n  Nu\u0301n\u0303ez\n'), 'José Núñez');
});

test('what the form cannot print is refused before saving', () => {
  for (const name of ['José Núñez', 'a'.repeat(40)]) assert.equal(validateSignatureText(name), null, name);
  assert.match(validateSignatureText(''), /enter your signature/);
  assert.match(validateSignatureText('a'.repeat(41)), /at most 40/);
  for (const name of ['Łukasz', 'Nguyễn', '王伟', 'Maria 🙂']) assert.match(validateSignatureText(name), /Upload a photo/, name);
});
