import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));

test('todas las respuestas llevan cabeceras de seguridad', () => {
  const todas = config.headers.find((h) => h.source === '/(.*)');
  assert.ok(todas, 'falta la regla /(.*)');
  const valor = (clave) => todas.headers.find((h) => h.key === clave)?.value;
  assert.equal(valor('X-Content-Type-Options'), 'nosniff');
  assert.equal(valor('X-Frame-Options'), 'DENY');
  assert.equal(valor('Referrer-Policy'), 'strict-origin-when-cross-origin');
  const csp = valor('Content-Security-Policy');
  for (const directiva of ["default-src 'self'", "script-src 'self'", "style-src 'self'", "frame-ancestors 'none'", "object-src 'none'"]) {
    assert.ok(csp.includes(directiva), `CSP sin ${directiva}`);
  }
});
