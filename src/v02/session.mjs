import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {get,save,dir,verifyApproved,entries,write,read,hash,digest} from './project.mjs';
import {coach} from './coach.mjs';
export const codexHome=()=>path.resolve(process.env.CODEX_HOME||path.join(os.homedir(),'.codex'));
export const currentSession=()=>process.env.CODEX_THREAD_ID||'';
const routeFile=(id,home=codexHome())=>path.join(home,'delphi-sessions',hash(id)+'.json');
export function lookup(id,home=codexHome()){
 if(typeof id!=='string'||!id)return null;
 try{const x=read(routeFile(id,home));return x.session===id&&typeof x.root==='string'?x.root:null;}catch{return null;}
}
export function begin(r,id=currentSession(),home=codexHome()){
 const s=get(r);verifyApproved(r,s);
 if(s.approved.digest!==digest(s)||!['approved','paused','blocked','waiting for session','building'].includes(s.status))throw Error('No current approved build to begin');
 if(s.session&&s.session!==id&&s.active)throw Error('This project is already attached to another session; pause it first');
 if(id){
   const other=lookup(id,home);
   if(other&&other!==r){let previous;try{previous=get(other);}catch{}if(previous?.active&&previous.session===id)throw Error('This session is already coaching another project; pause it first');}
   const f=routeFile(id,home);fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700});write(f,{root:r,session:id});
 }
 s.active=true;s.session=id||null;s.status='building';s.reason='Approved: begin implementation in the current agent turn.';s.stalls=0;s.lastTurn=null;s.hookObserved=false;save(r,s);
 return 'BEGIN BUILD NOW in '+r+'. Read '+path.join(dir(r),'approved','handoff.md')+' and the full approved oracles and any visual references. Make your own plan and carry it out in this same turn. Do not end the turn merely to announce approval, ask for a first prompt, or wait for a hook. Use normal permissions and stop only for genuine blockers, user interruption, or demonstrated completion. '+(id?'Attached to current Codex thread. Native coaching will continue if the user hook is installed and trusted; do not claim it is connected until observed.':'No Codex thread ID available. Start work anyway; automatic native coaching is not confirmed.')+' If hooks are unavailable, record progress explicitly with delphi report FILE in the project and continue useful work within this turn.';
}
export function reportProgress(r,message,id=currentSession()){
 const s=get(r);
 if(!s.active||s.session&&s.session!==id)throw Error('This session is not the active builder');
 verifyApproved(r,s);
 const result=coach(s,entries(s),message);
 s.history.push({type:'manual-report',session:id||null,at:new Date().toISOString(),status:s.status,reason:s.reason});
 save(r,s);return result;
}
