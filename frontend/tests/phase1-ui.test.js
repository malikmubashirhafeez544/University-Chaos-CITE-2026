'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(root, 'frontend', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'frontend', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'frontend', 'styles.css'), 'utf8');

test('frontend shell loads the local stylesheet and application script', () => {
  assert.match(html, /href="\/styles\.css"/);
  assert.match(html, /src="\/app\.js"/);
});

test('public challan verification requires both record identifiers', () => {
  assert.match(app, /name="challanNumber"[^>]*required/);
  assert.match(app, /name="verificationCode"[^>]*minlength="8"[^>]*maxlength="8"[^>]*required/);
  assert.match(app, /api\('\/api\/fees\/verify'/);
});

test('login and verification forms block duplicate submits and expose loading state', () => {
  assert.match(app, /form\.dataset\.submitting==='true'/);
  assert.match(app, /setFormBusy\(form,true/);
  assert.match(app, /setFormBusy\(form,false\)/);
  assert.match(css, /\.button-spinner/);
});

test('password visibility control has an accessible state', () => {
  assert.match(app, /aria-label="Show password" aria-pressed="false"/);
  assert.match(app, /action\.setAttribute\('aria-pressed',String\(showing\)\)/);
});
