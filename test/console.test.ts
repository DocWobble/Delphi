import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { establish } from '../src/anchors.ts';
import { processResult } from '../src/agent.ts';
import type { Agent } from '../src/agent.ts';
import { Controller } from '../src/controller.ts';
import { serve } from '../src/console.ts';
import { digest } from '../src/storage.ts';

function fixture() {
  const store = mkdtempSync(join(tmpdir(), 'delphi-rehearsal-'));
  const draft = join(store,'draft'); mkdirSync(draft);
  writeFileSync(join(draft,'draft.json'), JSON.stringify({ inputs:{mockups:['mockup-1.png']}, brief:{unresolved:[]} }));
  writeFileSync(join(draft,'mockup-1.png'), readFileSync(new URL('../examples/checksum/mockup.png',import.meta.url)));
  const references = join(store,'references.json');
  writeFileSync(references, JSON.stringify({ intendedResult:'Print the approved status', obligations:[
    {id:'V',anchor:'visual',standard:'Approved status',examination:'Inspect status',examiner:'local',check:'status.mjs'},
    {id:'F',anchor:'functional',standard:'Approved status',examination:'Inspect status',examiner:'local',check:'status.mjs'},
    {id:'A',anchor:'adversarial',standard:'Approved status',examination:'Inspect with stale input',examiner:'local',check:'status.mjs'}
  ] }));
  writeFileSync(join(store,'status.mjs'), "import {readFileSync} from 'node:fs'; if (readFileSync('/candidate/index.html','utf8') !== 'Approved') { console.log('Wrong status'); process.exit(1); }");
  return { store, anchor:establish(join(store,'anchors'),draft,references,true) };
}
const unit = (id: string) => ({
  id, outcome:'Render status', anchors:['V','F','A'], dependencies:[], preconditions:'Candidate exists',
  strategy:'Set status', success:'Approved observed', failure:'Wrong status', contingency:'Correct the candidate',
  containment:'Use candidate only', boundary:'Keep anchors intact', limit:'One attempt'
});
function decision(id: string) {
  return {disposition:'act',startingState:'Inspected',rationale:'Render the anchored result',verifiedUnits:[],units:[unit(id)]};
}

test('normal console flow rehearses pause, restart, rejection, repair and export', async () => {
  const { store,anchor } = fixture();
  let app: Awaited<ReturnType<typeof serve>>;
  let id = '';
  let calls = 0;
  const agent: Agent = { async run(turn) {
    calls++;
    if (calls === 1) { app.controller.control(id,'paused'); return {output:decision('initial'),events:[],usage:[]}; }
    if (calls === 3) { assert.match(turn.prompt,/Wrong status/); return {output:decision('repair'),events:[],usage:[]}; }
    writeFileSync(join(turn.workspace,'index.html'), calls === 2 ? 'Wrong' : 'Approved');
    return {output:{observed:'Candidate written',limitations:'None',ready:true},events:[],usage:[]};
  } };
  const post = async (path: string, data: unknown, token: string) => fetch(app.url + '/api/v1' + path, {
    method:'POST', headers:{Origin:app.url,'Content-Type':'application/json','X-Delphi-Token':token},body:JSON.stringify(data)
  });
  const session = async () => {
    const html = await (await fetch(app.url)).text();
    return html.match(/name="delphi-token" content="([^"]+)"/)?.[1] ?? '';
  };
  app = await serve(store,0,agent);
  try {
    let token = await session();
    assert.equal((await post('/runs',{anchor,turns:4,seconds:90},'wrong')).status,403);
    const created = await post('/runs',{anchor,turns:4,seconds:90},token);
    assert.equal(created.status,201);
    id = (await created.json()).id;
    await post('/runs/'+id+'/start',{},token);
    await app.controller.wait(id);
    assert.equal(app.controller.get(id).state.status,'paused');
    assert.equal(app.controller.get(id).step,'action');
    await app.close();
    app = await serve(store,0,agent);
    token = await session();
    assert.equal((await post('/runs/'+id+'/start',{},token)).status,202);
    await app.controller.wait(id);
    const state = app.controller.get(id).state;
    assert.equal(state.status,'complete');
    assert.equal(state.turns,4);
    assert.deepEqual(state.verdicts,{visual:'PASS', functional:'PASS', adversarial:'PASS'});
    assert.ok(app.controller.journal.events(id).some(event => event.type === 'candidate.rejected'));
    const stream = await fetch(app.url + '/api/v1/runs/'+id+'/events?after=0');
    assert.match(Buffer.from((await stream.body!.getReader().read()).value!).toString(),/run.created/);
    const archive = await fetch(app.url + '/api/v1/runs/'+id+'/export');
    assert.equal(archive.status,200);
    const bytes = Buffer.from(await archive.arrayBuffer());
    assert.equal(bytes.subarray(0,2).toString(),'PK');
    const archivePath = join(store, 'run.zip');
    writeFileSync(archivePath, bytes);
    const inspection = await processResult('unzip', ['-q', archivePath, '-d', join(store, 'export')], {
      cwd: store, deadline: Date.now() + 10000
    });
    assert.equal(inspection.code, 0);
    const exported = join(store,'export','Delphi-run');
    const manifest = JSON.parse(readFileSync(join(exported,'checksums.json'),'utf8')) as Record<string,string>;
    for (const [file,expected] of Object.entries(manifest)) assert.equal(digest(readFileSync(join(exported,file))),expected);
    if (process.env.DELPHI_REHEARSAL_ARCHIVE) writeFileSync(process.env.DELPHI_REHEARSAL_ARCHIVE, bytes, {mode:0o600});
  } finally { await app.close(); rmSync(store,{recursive:true,force:true}); }
});

test('unknown write is reconciled and counted, with no implicit replay', async () => {
  const { store,anchor } = fixture();
  const agent: Agent = {async run() { throw new Error('Must not dispatch'); }};
  let controller = new Controller(store,agent);
  try {
    const id = controller.create({anchor,turns:2,seconds:120,trial:'recovery'});
    const item = controller.get(id);
    item.state.status = 'running';
    item.state.turns = 1;
    item.dispatch = {phase:'action',write:true,files:{}};
    controller.journal.reserve('recovery',6);
    controller.journal.record('agent.dispatched',{},item);
    writeFileSync(join(item.state.workspace,'partial.txt'),'pending');
    await controller.shutdown();
    controller = new Controller(store,agent);
    controller.reconcile();
    const recovered = controller.get(id);
    assert.equal(recovered.state.status,'paused');
    assert.equal(recovered.step,'decision');
    assert.equal(recovered.state.turns,1);
    assert.equal(recovered.dispatch,undefined);
    assert.notEqual(recovered.state.candidate,digest('{}'));
    assert.deepEqual(controller.journal.allowance('recovery',6),{spent:1,cap:6});
    for (let count=1;count<6;count++) controller.journal.reserve('recovery',6);
    assert.throws(() => controller.journal.reserve('recovery',6),/exhausted/);
  } finally { await controller.shutdown(); rmSync(store,{recursive:true,force:true}); }
});
