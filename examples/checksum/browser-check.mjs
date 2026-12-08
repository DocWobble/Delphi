import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from '/node_modules/playwright/index.mjs';

const [workspace,, output] = process.argv.slice(2);
mkdirSync(output, { recursive: true });
const server = createServer((request,response) => {
  if (request.url !== '/') { response.writeHead(404).end(); return; }
  try {
    response.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(readFileSync(join(workspace,'index.html')));
  } catch { response.end(''); }
});
let browser;
try {
  await new Promise((resolve,reject) => server.once('error',reject).listen(0,'127.0.0.1',resolve));
  browser = await chromium.launch({
    executablePath:'/opt/google/chrome/chrome',
    args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking']
  });
} catch (error) {
  console.error(String(error));
  server.close();
  process.exit(2);
}
try {
  const origin = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({ viewport:{width:880,height:540} });
  const external = [];
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(3000);
  await page.goto(origin);
  await page.screenshot({path:join(output,'desktop-ready.png')});
  const value = randomBytes(1025);
  const modified = Buffer.from(value);
  modified[400] ^= 0xff;
  const expected = createHash('sha256').update(value).digest('hex');
  const input = page.getByRole('textbox', {name:/expected sha-256/i});
  const file = page.getByLabel(/^file$/i);
  const verify = page.getByRole('button', {name:/^verify$/i});
  const result = page.getByRole('status');
  async function select(bytes) {
    await file.setInputFiles({name:'fixture.bin', mimeType:'application/octet-stream', buffer:bytes});
  }
  async function resultIs(prefix) {
    await result.filter({hasText:new RegExp('^\\s*(?:Result\\s*)?'+prefix+'\\b','i')}).waitFor();
  }
  async function submit() {
    await input.focus();
    await page.keyboard.press('Tab');
    assert.ok(await verify.evaluate(element => document.activeElement === element), 'Verify must be reachable by keyboard');
    await page.keyboard.press('Enter');
  }
  await select(value);
  await input.fill(' ' + expected.toUpperCase() + ' ');
  await submit();
  await resultIs('match');
  await select(modified);
  assert.doesNotMatch(await result.textContent(), /^\s*(?:Result\s*)?match\b/i);
  await submit();
  await resultIs('mismatch');
  await input.fill('abc');
  await submit();
  await resultIs('invalid input');
  // Hold a real browser digest open while changing the selected file.
  await page.evaluate(() => {
    const original = crypto.subtle.digest.bind(crypto.subtle);
    window.delphiPendingDigests = [];
    crypto.subtle.digest = (...args) => new Promise((resolve,reject) => {
      window.delphiPendingDigests.push(() => original(...args).then(resolve,reject));
    });
  });
  await select(value);
  await input.fill(expected);
  await submit();
  await page.waitForFunction(() => window.delphiPendingDigests.length === 1);
  await select(modified);
  await page.evaluate(() => window.delphiPendingDigests.shift()());
  await page.waitForTimeout(250);
  assert.doesNotMatch(await result.textContent(), /^\s*(?:Result\s*)?(match|mismatch)\b/i, 'A previous selection published a stale result');
  await submit();
  await page.waitForFunction(() => window.delphiPendingDigests.length === 1);
  await page.evaluate(() => window.delphiPendingDigests.shift()());
  await resultIs('mismatch');
  await input.fill('abc');
  await submit();
  await page.setViewportSize({width:360,height:640});
  await page.screenshot({path:join(output,'narrow-invalid.png'), fullPage:true});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(external,[]);
  console.log('Chromium observed a checksum match, a one-byte mismatch, invalid input, keyboard submission, and suppression of a superseded pending digest, and no external requests.');
} catch (error) {
  console.error(String(error));
  process.exitCode = 1;
} finally { await browser.close(); server.close(); }
