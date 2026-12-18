/** Unit tests for recognising saved photo signatures. The app's TypeScript is compiled on the fly. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../ctpat-inspection/node_modules/typescript');

const source = fs.readFileSync(path.join(__dirname, '../../ctpat-inspection/app/models/signatureType.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const moduleExports = {};
new Function('exports', compiled)(moduleExports);
const { signatureTypeOf } = moduleExports;

const base64 = (bytes) => Buffer.from(bytes).toString('base64');

test('PNG and JPEG files are pictures', () => {
  assert.equal(signatureTypeOf(base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])), 'uploaded');
  for (const marker of [0xe0, 0xe1, 0xdb, 0xee]) {
    assert.equal(signatureTypeOf(base64([0xff, 0xd8, 0xff, marker, 0, 16])), 'uploaded', `marker ${marker.toString(16)}`);
  }
});

test('typed names are text, whatever they contain', () => {
  for (const name of ['Maria Gonzalez', 'JG', 'José Núñez', 'iVBORw0KGgo', '/9j/', '']) {
    assert.equal(signatureTypeOf(base64(name)), 'drawn', name);
  }
});
