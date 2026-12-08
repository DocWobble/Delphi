import { readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, relative } from 'node:path';
import { chromium } from '/node_modules/playwright/index.mjs';

const [, , id, probe] = process.argv;
const generated = JSON.parse(readFileSync('/anchor/oga.json', 'utf8'));
const journey = probe ? JSON.parse(probe) : generated.functional.find(item => item.id === id);
if (!journey || !Array.isArray(journey.steps)) throw new Error('Unknown examination');
const types = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.png':'image/png', '.jpg':'image/jpeg', '.json':'application/json' };
const server = createServer((request, response) => {
  try {
    const uri = new URL(request.url, 'http://localhost');
    const path = resolve('/candidate', '.' + decodeURIComponent(uri.pathname === '/' ? '/index.html' : uri.pathname));
    if (relative('/candidate', path).startsWith('..') || !lstatSync(path).isFile()) throw new Error('Outside candidate');
    response.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
  } catch { response.writeHead(404).end(); }
});
const records = [];
let browser;
try {
  await new Promise((resolve, reject) => server.once('error', reject).listen(0,'127.0.0.1',resolve));
  browser = await chromium.launch({ executablePath:'/opt/google/chrome/chrome', args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking'] });
} catch (error) {
  console.error(String(error));
  server.close();
  process.exit(2);
}
const assertions = ['visible', 'absent', 'text', 'value'];
const normalize = text => (text ?? '').trim().replace(/\s+/g, ' ');
let page;
try {
  const origin = 'http://127.0.0.1:' + server.address().port;
  const context = await browser.newContext({ viewport: { width: 960, height: 650 }, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  page = await context.newPage();
  page.setDefaultTimeout(3000);
  const response = await page.goto(origin);
  if (!response?.ok()) { console.error('Candidate entry /index.html unavailable'); process.exitCode = probe ? 2 : 1; }
  else {
    await page.screenshot({path:'/evidence/desktop-ready.png', fullPage:true});
    await page.setViewportSize({width:390,height:650});
    await page.screenshot({path:'/evidence/narrow-ready.png', fullPage:true});
    await page.setViewportSize({width:960,height:650});
    for (const step of journey.steps) {
      const target = page.locator(step.selector || 'html');
      try {
        if (step.action === 'reload') await page.reload();
        else if (step.action === 'fill') await target.fill(step.value);
        else if (step.action === 'click') await target.click();
        else if (step.action === 'press') await target.press(step.value);
        else if (step.action === 'visible') await target.waitFor({ state:'visible' });
        else if (step.action === 'absent') await target.waitFor({ state:'hidden' });
        else if (step.action === 'text' || step.action === 'value') {
          await target.waitFor({ state:'visible' });
          const observed = step.action === 'text' ? normalize(await target.textContent()) : await target.inputValue();
          if (observed !== (step.action === 'text' ? normalize(step.value) : step.value)) {
            records.push({ step, observed });
            throw new Error('Observed ' + JSON.stringify(observed) + ' instead of ' + JSON.stringify(step.value));
          }
          records.push({ step, observed });
          continue;
        } else throw new Error('Unknown operation');
        records.push({ step, observed: 'executed' });
      } catch (error) {
        records.push({ step, error:String(error) });
        process.exitCode = probe && !assertions.includes(step.action) ? 2 : 1;
        break;
      }
    }
  }
  await page.screenshot({ path:'/evidence/desktop.png', fullPage:true });
  await page.setViewportSize({ width:390,height:650 });
  await page.screenshot({ path:'/evidence/narrow.png', fullPage:true });
} catch (error) {
  console.error(String(error));
  process.exitCode = 2;
} finally {
  writeFileSync('/evidence/steps.json', JSON.stringify(records,null,2));
  console.log(JSON.stringify(records));
  await browser.close();
  server.close();
}
