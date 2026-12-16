import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {get,save,dir,verifyApproved,entries,root} from './project.mjs';
import {coach} from './coach.mjs';
import {lookup,codexHome} from './session.mjs';
const script=fileURLToPath(import.meta.url);
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
export function install(r,{user=false,home=codexHome()}={}){
  const folder=user?home:path.join(r,'.codex');fs.mkdirSync(folder,{recursive:true});
  const p=path.join(folder,'hooks.json');
  const cfg=fs.existsSync(p)?JSON.parse(fs.readFileSync(p,'utf8')):{hooks:{}};
  cfg.hooks??={};
  const command=[process.execPath,script,user?'--user':r].map(quote).join(' ');
  for(const event of ['SessionStart','UserPromptSubmit','Stop','Interrupt','SessionEnd']){
    const groups=cfg.hooks[event]??[];
    if(!Array.isArray(groups))throw Error('Unexpected existing hook config: '+event);
    if(!groups.some(g=>g.hooks?.some(h=>h.command===command))){
      groups.push({hooks:[{type:'command',command,timeout:event==='Interrupt'||event==='SessionEnd'?3:30,statusMessage:'Delphi '+event}]});
    }
    cfg.hooks[event]=groups;
  }
  fs.writeFileSync(p,JSON.stringify(cfg,null,2)+'\n',{mode:0o600});return p;
}
export function handle(r,event,{routed=false}={}){
  if(!event.cwd||typeof event.session_id!=='string'||!event.session_id)return {};
  const s=get(r);
  if(!s.active||!s.approved||s.session&&s.session!==event.session_id)return {};
  if(routed){if(s.session!==event.session_id)return {};}
  else if(s.session!==event.session_id){try{if(root(event.cwd)!==r)return {};}catch{return {};}}
  const name=event.hook_event_name;
  if(!['SessionStart','UserPromptSubmit','Stop','Interrupt','SessionEnd'].includes(name))return {};
  if(name==='Interrupt'||name==='SessionEnd'){if(s.session!==event.session_id)return {};s.active=false;s.session=null;s.status='paused';s.reason=name;save(r,s);return {};}
  try{verifyApproved(r,s);}catch(e){s.status='blocked';s.active=false;s.reason=e.message;save(r,s);return {systemMessage:'Delphi paused: '+e.message};}
  if(!s.session&&name==='Stop')return {systemMessage:'Delphi is waiting for an interactive session start or user prompt.'};
  s.session=event.session_id;s.hookObserved=true;
  if(name==='SessionStart'||name==='UserPromptSubmit'){
    s.status='building';save(r,s);
    const context='Delphi is active for '+s.name+'. Read the binding contracts and handoff in '+path.join(dir(r),'approved')+'. Follow normal user authorization; user instructions to pause or stop take precedence. If asked to pause, call delphi pause. Plan and build toward the anchors; end build turns with the handoff report.';
    return {hookSpecificOutput:{hookEventName:name,additionalContext:context}};
  }
  // Stop continuations can share a turn ID, so deduplicate the actual response as well.
  const key=JSON.stringify([event.turn_id,event.last_assistant_message]);
  if(s.lastTurn===key)return {};
  s.lastTurn=key;
  const result=coach(s,entries(s),event.last_assistant_message);
  s.history.push({type:'turn',session:s.session,turn:event.turn_id,at:new Date().toISOString(),response:event.last_assistant_message??null,reason:s.reason,status:s.status});
  save(r,s);return result;
}
export function route(event,home=codexHome()){
  const r=lookup(event.session_id,home);return r?handle(r,event,{routed:true}):{};
}
if(process.argv[1]&&path.resolve(process.argv[1])===script){
  try{const event=JSON.parse(fs.readFileSync(0,'utf8'));console.log(JSON.stringify(process.argv[2]==='--user'?route(event):handle(path.resolve(process.argv[2]),event)));}
  catch(e){console.log(JSON.stringify({systemMessage:'Delphi coaching unavailable: '+e.message}));}
}
