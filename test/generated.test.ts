import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { processResult } from '../src/agent.ts';
import type { Agent } from '../src/agent.ts';
import { loadPackage } from '../src/anchors.ts';
import { serve } from '../src/console.ts';

const intent = 'Normalize a name to lowercase and trim whitespace. Show a Name input, a Normalize button and the result.';
const stress = 'An examiner can try alternate whitespace and case for the same name.';
const steps = [
  { action:'fill', selector:'#name', value:'Ada' },
  { action:'click', selector:'button', value:'' },
  { action:'value', selector:'#result', value:'ada' }
];
const anchors = {
  visual:[{ id:'V', source:{field:'intent',excerpt:'Show a Name input'}, standard:'A clear name form and result',
    state:'Ready', viewport:'desktop', reference:'', layout:[{kind:'heading',label:'Normalize a name'},
      {kind:'input',label:'Name'},{kind:'button',label:'Normalize'}] }],
  functional:[{ id:'F', source:{field:'intent',excerpt:'Normalize a name to lowercase'}, standard:'Normalized name is visible',
    startingState:'Fresh page', journey:'Enter Ada and click Normalize', outcome:'ada', runner:'browser', steps, evidence:'Observed result text' }],
  adversarial:[{ id:'A', source:{field:'stress',excerpt:'alternate whitespace and case'}, standard:'Equivalent names give the same output',
    role:'Independent operator', scenario:'Enter an equivalent name with fresh whitespace', allowed:'Vary input with no other change',
    rejection:'Equivalent name normalizes incorrectly', evidence:'Real browser observation', mayVary:['F'] }],
  questions:[]
};
const decision = (repair: boolean) => ({
  disposition:'act', startingState:'Inspected candidate', rationale:repair?'Respond to observed whitespace rejection':'Build the approved workflow',
  verifiedUnits:[], units:[{ id:repair?'trim':'normalizer', outcome:'Return normalized name', anchors:repair?['A','F']:['V','F','A'], dependencies:[],
    preconditions:'Candidate workspace', strategy:'Implement normalization', success:'Expected result', failure:'Unexpected result',
    contingency:'Inspect and correct', containment:'Candidate only', boundary:'Fixed anchors', limit:'One action' }]
});

test('agent authors all anchors and a fresh adversarial input drives a repair under the same package', async () => {
  const root = mkdtempSync(join(tmpdir(), 'delphi-generated-test-'));
  const calls: string[] = [];
  let writes = 0;
  const agent: Agent = { async run(turn) {
    calls.push(turn.phase);
    const output = (() => {
      if (turn.phase === 'anchor') return { intendedResult:'Normalize names', visual:'Form and status reference',
        functional:'Real normalization journey', adversarial:'Fresh equivalents', unresolved:[] };
      if (turn.phase === 'anchor-references') return anchors;
      if (turn.phase === 'decision') {
        if (writes) assert.match(turn.prompt,/Protected fresh-input probe reproduced/);
        return decision(writes > 0);
      }
      if (turn.phase === 'independent-examination') return {
        observation:'A fresh equivalent name must normalize identically.', reproduction:'Use surrounding spaces and uppercase.',
        limitation:'Evaluate rendered text in Chromium.', basedOn:'F',
        probe:[{ ...steps[0], value:'  ADA  ' }, ...steps.slice(1)]
      };
      if (turn.phase === 'action') {
        writes++;
        writeFileSync(join(turn.workspace,'index.html'), '<!doctype html><label>Name<input id="name"></label><button>Normalize</button><input id="result" readonly>' +
          '<script>document.querySelector("button").onclick=()=>{document.querySelector("#result").value=document.querySelector("#name").value.toLowerCase()' +
          (writes > 1 ? '.trim()' : '') + '}</script>');
        return {observed:'Wrote the candidate',limitations:'Requires an examiner',ready:true};
      }
      throw new Error('Unexpected phase ' + turn.phase);
    })();
    return { output, events:[], usage:[] };
  } };
  const app = await serve(root,0,agent);
  const browser = await chromium.launch({executablePath:process.env.DELPHI_CHROMIUM ?? '/opt/google/chrome/chrome'});
  try {
    const page = await browser.newPage();
    await page.goto(app.url);
    await page.getByText('Draft and establish anchors').click();
    await page.getByLabel('Intent').fill(intent);
    await page.getByLabel('Stress profile').fill(stress);
    await page.getByRole('button',{name:'Draft anchors',exact:true}).click();
    await page.getByText('Review the exact package Delphi generated').waitFor();
    assert.equal(await page.locator('#generated-anchors img').count(),1);
    const refused = await page.evaluate(async () => {
      const token = document.querySelector<HTMLMetaElement>('meta[name=delphi-token]')!.content;
      const draft = sessionStorage.getItem('delphi-draft-id');
      return (await fetch('/api/v1/drafts/' + draft + '/establish', {
        method:'POST', headers:{'Content-Type':'application/json','X-Delphi-Token':token},
        body:JSON.stringify({approve:true,review:'superseded'})
      })).status;
    });
    assert.equal(refused,400);
    await page.getByLabel('Approve these exact governing references').check();
    await page.getByRole('button',{name:'Approve anchor package'}).click();
    await page.getByText('Anchor package approved').waitFor();
    await page.getByRole('button',{name:'Create run'}).click();
    await page.getByRole('button',{name:'Start / resume'}).click();
    await page.waitForFunction(() => location.hash.length === 37);
    const id = new URL(page.url()).hash.slice(1);
    await app.controller.wait(id);
    const {state} = app.controller.get(id);
    assert.equal(state.status,'partial');
    assert.deepEqual(state.verdicts,{visual:'UNPROVEN',functional:'PASS',adversarial:'UNPROVEN'});
    const events = app.controller.journal.events(id);
    const rejected = events.find(event => event.type === 'candidate.rejected');
    assert.ok(rejected);
    assert.match(JSON.stringify(rejected.data),/Protected fresh-input probe reproduced/);
    assert.equal(events.filter(event => event.type === 'candidate.archived').length,2);
    assert.deepEqual(calls,['anchor','anchor-references','decision','action','independent-examination','decision','action','independent-examination']);
    const governing = loadPackage(join(root,'anchors'),state.anchor);
    assert.equal(governing.oga?.visual[0].reference,'view-V.png');
    assert.equal(governing.oga?.functional[0].source.excerpt,'Normalize a name to lowercase');
    const stale = {anchor:state.anchor,candidate:'obsolete',obligation:'V',examiner:'Observer',verdict:'PASS' as const,observation:'Visible',bytes:Buffer.from('Observed')};
    assert.throws(() => app.controller.recordReceipt(id,stale),/current examination authority/);
    app.controller.recordReceipt(id,{ ...stale,candidate:state.candidate });
    assert.equal(app.controller.get(id).state.verdicts.visual,'PASS');
    const exported = await fetch(app.url + '/api/v1/runs/' + id + '/export');
    assert.equal(exported.status,200);
    const archive = join(root,'evidence.zip');
    writeFileSync(archive, Buffer.from(await exported.arrayBuffer()));
    const method = await processResult('unzip',['-p',archive,'Delphi-run/METHOD.md'],{cwd:root,deadline:Date.now()+5000});
    assert.equal(method.code,0);
    assert.match(method.stdout,/References produced by the agent/);
    assert.match(method.stdout,/candidate.rejected.*decision.recorded.*action.observed.*examiner.observed/);
    assert.match(method.stdout,/Examiner authority: Vary input with no other change/);
  } finally { await browser.close(); await app.close(); rmSync(root,{recursive:true,force:true}); }
});
