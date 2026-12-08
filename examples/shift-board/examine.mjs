import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [workspace, evidenceDirectory] = process.argv.slice(2).map(path => resolve(path));
const playwright = process.env.PLAYWRIGHT_MODULE;
if (!playwright) throw new Error('Set PLAYWRIGHT_MODULE to a local Playwright entry module.');
const { chromium } = await import(pathToFileURL(resolve(playwright)).href);
mkdirSync(evidenceDirectory, { recursive: true });
const html = readFileSync(join(workspace, 'index.html'));
const server = createServer((request, response) => {
  if (request.url !== '/') { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
const results = [];
const attemptedExternal = [];
try {
  const context = await browser.newContext({ viewport: { width: 960, height: 640 } });
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    attemptedExternal.push(new URL(route.request().url()).origin);
    return route.abort();
  });
  const page = await context.newPage();
  async function focus(target) {
    await target.waitFor();
    for (let attempt = 0; attempt < 20; attempt++) {
      if (await target.evaluate(element => element === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error('Could not reach requested control by keyboard');
  }
  const input = page.getByRole('textbox').first();
  const entered = [];
  async function boardState() {
    const counts = {};
    for (const name of ['Open', 'Handed off']) {
      const region = page.getByRole('region', { name, exact: true });
      counts[name] = await Promise.all(entered.map(async text => [
        text, await region.getByText(text, { exact: true }).count()
      ]));
      assert.equal(await region.getByRole('listitem').count(), counts[name].reduce((sum, [, count]) => sum + count, 0));
    }
    return counts;
  }
  const add = async text => {
    await focus(input);
    await page.keyboard.insertText(text);
    await page.keyboard.press('Enter');
    await page.getByText(text, { exact: true }).first().waitFor();
    entered.push(text);
  };
  const handoff = text => page.getByRole('button', { name: /hand.?off/i }).filter({ visible: true }).all()
    .then(async buttons => {
      if (buttons.length === 1) return buttons[0];
      const selected = await page.getByText(text, { exact: true }).evaluate(element => {
        let node = element;
        for (let i = 0; node && i < 5; i++, node = node.parentElement) {
          const matches = [...node.querySelectorAll('button')].filter(button => /hand.?off/i.test(button.textContent));
          if (matches.length === 1) return [...document.querySelectorAll('button')].indexOf(matches[0]);
        }
        return -1;
      });
      assert.ok(selected >= 0, 'Selected note has a uniquely attributable Handoff action');
      return page.locator('button').nth(selected);
    });
  async function examine(obligation, operation) {
    try { results.push({ obligation, verdict: 'PASS', observation: await operation() }); }
    catch (error) { results.push({ obligation, verdict: 'FAIL', observation: String(error) }); }
  }

  await page.goto(origin);
  await examine('F-lifecycle', async () => {
    const first = 'Review the incoming queue';
    const second = 'Confirm the closing checklist';
    await add(first);
    await add(second);
    const control = await handoff(second);
    await focus(control);
    await page.keyboard.press('Enter');
    const snapshot = await boardState();
    assert.deepEqual(snapshot.Open, [[first, 1], [second, 0]]);
    assert.deepEqual(snapshot['Handed off'], [[first, 0], [second, 1]]);
    await page.reload();
    assert.deepEqual(await boardState(), snapshot);
    assert.deepEqual(attemptedExternal, []);
    return 'Added two notes by keyboard, handed off the second, and observed the same accessible state after reloading. The workflow made no external requests.';
  });
  await page.screenshot({ path: join(evidenceDirectory, 'desktop.png') });

  await examine('A-operator', async () => {
    await page.setViewportSize({ width: 320, height: 568 });
    for (const text of ["Confirm backup completed", "Record maintenance window", "Close yesterday’s incident", "Update the support queue"]) {
      await add(text);
      await focus(await handoff(text));
      await page.keyboard.press("Enter");
    }
    const long = 'Urgent ' + 'unbroken-reference-'.repeat(15) + ' end of shift';
    await add(long);
    const control = await handoff(long);
    await focus(control);
    const focused = await control.evaluate(element => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return {
        inside: box.left >= 0 && box.right <= innerWidth,
        focus: style.outlineStyle !== 'none' || style.boxShadow !== 'none'
      };
    });
    await page.screenshot({ path: join(evidenceDirectory, 'narrow-focused.png'), fullPage: true });
    await page.keyboard.press('Space');
    const state = await boardState();
    assert.deepEqual(state['Handed off'].at(-1), [long, 1]);
    assert.equal(await page.getByText(long, { exact: true }).count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Content overflows a 320px viewport');
    assert.ok(focused.inside, 'Focused Handoff control is clipped');
    assert.ok(focused.focus, 'Focused Handoff control has no outline or shadow');
    const active = await page.evaluate(() => document.activeElement?.tagName);
    assert.notEqual(active, 'BODY', 'Moving a note drops keyboard focus to the page body');
    const confirmation = await page.evaluate(note => {
      const visible = element => {
        const { width, height, bottom, top } = element.getBoundingClientRect();
        return width > 1 && height > 1 && bottom > 0 && top < innerHeight &&
          getComputedStyle(element).clipPath === 'none';
      };
      return [...document.querySelectorAll('[role=status], li')].some(element =>
        (element.matches('[role=status]') ? /handed off/i.test(element.textContent) : element.textContent.includes(note)) && visible(element));
    }, long);
    await page.screenshot({ path: join(evidenceDirectory, 'narrow-after-handoff.png') });
    await page.reload();
    assert.deepEqual(await boardState(), state);
    assert.ok(confirmation, 'At 320px, after moving the long note by keyboard, focus jumps to the remaining Open action while the moved note is below the fold. The only confirmation is visually hidden, leaving a sighted keyboard operator without visible feedback in the current viewport.');
    return 'At 320px, the keyboard handoff kept visible confirmation, readable content, and usable focus. The long note remained singular and in the correct state after reload.';
  });
  results.push({ obligation: 'V-board', verdict: 'UNPROVEN', observation: 'Inspect desktop.png and narrow-focused.png against the approved mockup.' });
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
writeFileSync(join(evidenceDirectory, 'browser-observations.json'), JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
