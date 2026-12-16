import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {init,propose,approve,feedback,activate,get,exportPackage,digest} from '../src/v02/project.mjs';
import {install,handle} from '../src/v02/hooks.mjs';
const proposal={destination:'Working tool',functional:[{id:'F1',title:'Use',narrative:'The user opens and uses the tool.'}],functionalAcceptance:'The user finishes.',adversarial:[{id:'A1',title:'Interruption',narrative:'The user loses connectivity mid-task.',resistance:'Work remains intact.'}],jointAcceptance:'Both encounters succeed.'};
const report=(updates,finalReview=false,blocker='')=>'<delphi-report>'+JSON.stringify({updates,next:'continue',blocker,finalReview})+'</delphi-report>';
const update=(id,state='demonstrated')=>({id,state,observation:'Observed actual behavior',evidence:'record of real interaction'});
function fixture(t){const r=fs.mkdtempSync(path.join(os.tmpdir(),'delphi-'));t.after(()=>fs.rmSync(r,{recursive:true,force:true}));fs.writeFileSync(path.join(r,'intent'),'a tool');fs.writeFileSync(path.join(r,'environment'),'public environment');init(r,'Tool',path.join(r,'intent'),path.join(r,'environment'));return r;}
const event=(r,kind,extra={})=>({cwd:r,hook_event_name:kind,session_id:'native-session',...extra});
test('review binds exact proposal; revisions require fresh approval; export is portable',t=>{
 const r=fixture(t);const first=propose(r,proposal);feedback(r,'Adjust interruption');assert.throws(()=>approve(r,first));const second=propose(r,{...proposal,jointAcceptance:'Both encounters succeed after reconnect.'});assert.notEqual(first,second);assert.throws(()=>approve(r,first));approve(r,second);const out=path.join(r,'export');exportPackage(r,out);assert.match(fs.readFileSync(path.join(out,'adversarial.md'),'utf8'),/Work remains intact/);assert.equal(get(r).active,false);
});
test('native turn coaching, evidence, contradictory observations, integrated completion',t=>{
 const r=fixture(t);approve(r,propose(r,proposal));activate(r);install(r);install(r);const config=JSON.parse(fs.readFileSync(path.join(r,'.codex','hooks.json'),'utf8'));assert.equal(config.hooks.Stop.length,1);assert(!config.hooks.PreToolUse);
 assert.match(handle(r,event(r,'SessionStart')).hookSpecificOutput.additionalContext,/binding contracts/);
 assert.deepEqual(handle(r,event(r,'Stop',{session_id:'other',last_assistant_message:report([update('F1')])})),{});
 let res=handle(r,event(r,'Stop',{turn_id:'1',last_assistant_message:report([update('F1')])}));assert.equal(res.decision,'block');assert.match(res.reason,/A1/);assert.equal(get(r).progress.F1.state,'demonstrated');
 res=handle(r,event(r,'Stop',{turn_id:'2',last_assistant_message:report([update('F1','contradicted'),update('A1')])}));assert.match(res.reason,/F1/);assert.equal(get(r).status,'building');
 res=handle(r,event(r,'Stop',{turn_id:'3',last_assistant_message:report([update('F1'),update('A1')],true)}));assert.deepEqual(res,{});assert.equal(get(r).status,'complete');assert.equal(get(r).active,false);
});
test('blockers and interrupts yield without trapping the terminal',t=>{
 const r=fixture(t);approve(r,propose(r,proposal));activate(r);handle(r,event(r,'SessionStart'));handle(r,event(r,'Stop',{turn_id:'1',last_assistant_message:report([],false,'Authentication needed')}));assert.equal(get(r).status,'blocked');activate(r);handle(r,event(r,'SessionStart'));handle(r,event(r,'Interrupt'));assert.equal(get(r).active,false);assert.deepEqual(handle(r,event(r,'Stop',{turn_id:'2'})),{});
});
test('unsupported claims do not complete and stagnant coaching yields',t=>{
 const r=fixture(t);approve(r,propose(r,proposal));activate(r);handle(r,event(r,'SessionStart'));handle(r,event(r,'Stop',{turn_id:'1',last_assistant_message:report([{...update('F1'),evidence:''}],true)}));assert.equal(get(r).progress.F1.state,'working');handle(r,event(r,'Stop',{turn_id:'2',last_assistant_message:'Done'}));handle(r,event(r,'Stop',{turn_id:'3',last_assistant_message:'Done'}));assert.equal(get(r).status,'paused');
});

test('pending revision cannot be bypassed by pause; changed contracts are detected',t=>{
 const r=fixture(t);approve(r,propose(r,proposal));feedback(r,'Change it');
 assert.throws(()=>activate(r));
 const d=propose(r,{...proposal,jointAcceptance:'New outcome'});approve(r,d);
 fs.appendFileSync(path.join(r,'.delphi','approved','functional.md'),'\nAltered');
 assert.throws(()=>activate(r),/Approved contract changed/);
});
test('review console serves executable browser script and checks stale approval',async t=>{
 const r=fixture(t);const d=propose(r,proposal);
 const {serve}=await import('../src/v02/console.mjs');const {Script}=await import('node:vm');
 const server=await serve(r);t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url=server.delphiUrl;
 const html=await (await fetch(url)).text();
 assert.match(html,/Oracle proposal/);
 const js=html.match(/<script>([\s\S]*?)<\/script>/)[1];assert.doesNotThrow(()=>new Script(js));
 const state=await (await fetch(url+'/state')).json();assert.equal(state.digest,d);
 const post=(route,body)=>fetch(url+'/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await post('approve',{digest:'stale'})).status,400);
 assert.equal((await post('approve',{digest:d})).status,200);
 assert.equal(get(r).status,'approved');
});

test('fresh compiler receives the exact input and full qualitative example, not a deficient draft',async t=>{
 const r=fixture(t);propose(r,proposal);
 const {compile}=await import('../src/v02/compiler.mjs');
 let scratch;
 const output=await compile(r,async opts=>{
  scratch=opts.cwd;assert.notEqual(opts.cwd,r);
  assert.match(opts.prompt,/extrapolation exercise, not a summary/i);
  assert.match(opts.prompt,/The impatient multitasker/);
  assert.match(opts.prompt,/The inhospitable browsing environment/);
  assert.match(opts.prompt,/"intent": "a tool"/);
  assert.doesNotMatch(opts.prompt,/"previousProposal"/);
  assert.equal(opts.images.length,0);
  assert(fs.existsSync(opts.schemaPath));
  return {...proposal,functional:[{...proposal.functional[0],narrative:'An expanded sequence of actual behavior.\\n\\nA second connected paragraph.'.replaceAll('\\n','\n')}]};
 });
 assert.match(output.functional,/A second connected paragraph/);
 assert.equal(get(r).status,'review');assert.equal(get(r).approved,null);
 assert(!fs.existsSync(scratch));
});
test('compiler preserves revision feedback and rejects failure or stale results without overwriting',async t=>{
 const r=fixture(t);const d=propose(r,proposal);feedback(r,'Expand the adverse encounter');
 const {compile}=await import('../src/v02/compiler.mjs');
 await assert.rejects(compile(r,async()=>{throw Error('quota')}),/quota/);
 assert.equal(digest(get(r)),d);assert.equal(get(r).status,'revision requested');
 await assert.rejects(compile(r,async opts=>{
  assert.match(opts.prompt,/"previousProposal"/);assert.match(opts.prompt,/Expand the adverse encounter/);
  feedback(r,'Newer correction');return proposal;
 }),/Project changed/);
 assert.equal(get(r).feedback.at(-1).message,'Newer correction');
 const result=await compile(r,async()=>({...proposal,jointAcceptance:'Revised outcome'}));
 assert.notEqual(result.digest,d);assert.equal(get(r).status,'review');
});

test('approval handoff starts in original thread and user hook routes outside project cwd',async t=>{
 const r=fixture(t);const home=path.join(r,'fake-home');
 approve(r,propose(r,proposal));
 const {begin,lookup}=await import('../src/v02/session.mjs');const {route}=await import('../src/v02/hooks.mjs');
 assert.match(begin(r,'existing-thread',home),/BEGIN BUILD NOW/);
 assert.equal(get(r).status,'building');assert.equal(get(r).session,'existing-thread');assert.equal(get(r).hookObserved,false);
 assert.equal(lookup('existing-thread',home),r);
 const outside={cwd:path.dirname(r),session_id:'existing-thread',hook_event_name:'Stop',turn_id:'1',last_assistant_message:report([update('F1')])};
 assert.deepEqual(route({...outside,session_id:'stranger'},home),{});
 assert.equal(route(outside,home).decision,'block');assert.equal(get(r).hookObserved,true);assert.equal(get(r).progress.F1.state,'demonstrated');
 route({...outside,hook_event_name:'Interrupt'},home);assert.equal(get(r).active,false);assert.deepEqual(route(outside,home),{});
 install(r,{user:true,home});install(r,{user:true,home});const config=JSON.parse(fs.readFileSync(path.join(home,'hooks.json'),'utf8'));assert.equal(config.hooks.Stop.length,1);
});
test('already approved waiting project begins even without available hook or thread ID',async t=>{
 const r=fixture(t);approve(r,propose(r,proposal));activate(r);
 const {begin,reportProgress}=await import('../src/v02/session.mjs');
 assert.match(begin(r,'',path.join(r,'fake-home')),/Start work anyway/);
 assert.equal(get(r).status,'building');assert.equal(get(r).hookObserved,false);
 assert.equal(reportProgress(r,report([update('F1')]),'').decision,'block');
 assert.equal(get(r).progress.F1.state,'demonstrated');
});
