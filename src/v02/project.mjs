import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const hash = x => crypto.createHash('sha256').update(x).digest('hex');
export const read = p => JSON.parse(fs.readFileSync(p,'utf8'));
export function write(p,x) {
  const temp=p+'.'+crypto.randomUUID()+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(x,null,2)+'\n',{mode:0o600});
  fs.renameSync(temp,p);
}
const required=(x,label)=>{if(typeof x!=='string'||!x.trim()) throw Error('Missing '+label);return x.trim();};
export function validate(raw) {
  const ids=new Set();
  const list=(a,kind)=>{
    if(!Array.isArray(a)||!a.length) throw Error('Missing '+kind+' scenes');
    return a.map(s=>{
      const id=required(s.id,'scene ID');
      if(!/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(id)||ids.has(id)||id==='visual') throw Error('Invalid or duplicate scene ID: '+id);
      ids.add(id);
      return {id,title:required(s.title,'title'),narrative:required(s.narrative,'narrative'),...(kind==='adversarial'?{resistance:required(s.resistance,'successful resistance')}:{})};
    });
  };
  return {destination:required(raw.destination,'destination'),functional:list(raw.functional,'functional'),functionalAcceptance:required(raw.functionalAcceptance,'functional acceptance'),adversarial:list(raw.adversarial,'adversarial'),jointAcceptance:required(raw.jointAcceptance,'joint acceptance')};
}
export function root(cwd=process.cwd()){
  let p=path.resolve(cwd);
  for(;;){if(fs.existsSync(path.join(p,'.delphi','project.json'))) return p;
    const up=path.dirname(p);if(up===p) throw Error('No Delphi project here. Run delphi init in the target workspace.');p=up;}
}
export const dir=r=>path.join(r,'.delphi');
const file=r=>path.join(dir(r),'project.json');
export const get=r=>read(file(r));
export const save=(r,s)=>write(file(r),s);
export function init(r,name,intent,environment,images=[]){
  const s={version:'0.2',name:required(name,'project name'),intent:required(fs.readFileSync(intent,'utf8'),'intent'),environment:required(fs.readFileSync(environment,'utf8'),'environment'),images:[],proposal:null,approved:null,feedback:[],status:'draft',active:false,session:null,progress:{},history:[]};
  const assets=images.map((p,i)=>{
    const ext=path.extname(p).toLowerCase();
    if(!['.png','.jpg','.jpeg','.webp'].includes(ext))throw Error('Unsupported visual reference '+p);
    return {name:'mockup-'+(i+1)+ext,bytes:fs.readFileSync(p)};
  });
  fs.mkdirSync(dir(r),{mode:0o700});
  fs.mkdirSync(path.join(dir(r),'visual'),{mode:0o700});
  for(const a of assets){fs.writeFileSync(path.join(dir(r),'visual',a.name),a.bytes,{mode:0o600});s.images.push({name:a.name,sha:hash(a.bytes)});}
  save(r,s);return s;
}
export function verifyImages(r,s){for(const a of s.images)if(hash(fs.readFileSync(path.join(dir(r),'visual',a.name)))!==a.sha)throw Error('Original visual reference changed: '+a.name);}
export const digest=s=>hash(JSON.stringify({intent:s.intent,environment:s.environment,images:s.images,proposal:s.proposal}));
export const entries=s=>[...(s.images.length?[{id:'visual',title:'Original visual reference(s)',kind:'visual'}]:[]),...s.approved.oracles.functional.map(x=>({...x,kind:'functional'})),...s.approved.oracles.adversarial.map(x=>({...x,kind:'adversarial'}))];
export function propose(r,raw){
  const s=get(r);if(s.active)throw Error('Pause coaching before revising the contracts');
  verifyImages(r,s);s.proposal=validate(raw);s.status='review';s.history.push({type:'proposal',digest:digest(s),at:new Date().toISOString(),oracles:s.proposal});save(r,s);return digest(s);
}
export function feedback(r,message){const s=get(r);s.feedback.push({message:required(message,'feedback'),at:new Date().toISOString()});s.status='revision requested';s.active=false;s.session=null;save(r,s);}
export function markdown(s,p=s.proposal){
  const f='# Functional oracle — '+s.name+'\n\n'+p.destination+'\n\n'+p.functional.map(x=>'## '+x.id+' — '+x.title+'\n\n'+x.narrative).join('\n\n')+'\n\n**Successful visit:** '+p.functionalAcceptance+'\n';
  const a='# Adversarial oracle — '+s.name+'\n\n'+p.adversarial.map(x=>'## '+x.id+' — '+x.title+'\n\n'+x.narrative+'\n\n**Successful resistance:** '+x.resistance).join('\n\n')+'\n\n## Joint acceptance\n'+p.jointAcceptance+'\n';
  return {f,a};
}
export const handoff=s=> '# Approved Delphi contracts\n\nRead functional.md, adversarial.md and the original visual references in visual/. They are binding definitions of the finished outcome, not a checklist of implementation steps. Original intent and environment are in intent.md and environment.md. Develop your own plan, then carry it out within normal user authorization and tool permissions. Do not weaken or replace the anchors. Demonstrate real behavior, not merely source changes or passing internal tests. Reopen contradicted outcomes. Use independent examination where available and label the provenance of evidence accurately. Yield for real blockers, authentication, permission, budget exhaustion or user requests to pause.\n\nAt each build turn end append a JSON report between <delphi-report> and </delphi-report> to your normal response, using the approved scene IDs (visual if supplied). Example: <delphi-report>{"updates":[{"id":"F1","state":"demonstrated","observation":"What actually happened in the real artifact","evidence":"Artifact path, observed interaction or reproduction; identify limitations"}],"next":"Next meaningful outcome","blocker":"","finalReview":false}</delphi-report>. States: pending, working, demonstrated, contradicted. A demonstrated entry requires an observed outcome AND concrete supporting evidence, not a plan or a claim of code completion. Report changes affecting previous demonstrations. If all anchors have been realized, perform one integrated final walkthrough of the actual finished artifact and report every ID as demonstrated in that same final report with finalReview:true. Include the real remaining limitations. Delphi tracks reported evidence, not independent certification.\n';
export function materialize(r,s,destination){
  const {f,a}=markdown(s,s.approved.oracles);fs.mkdirSync(destination,{recursive:true,mode:0o700});
  for(const [n,c] of Object.entries({'functional.md':f,'adversarial.md':a,'intent.md':s.intent,'environment.md':s.environment,'handoff.md':handoff(s)}))fs.writeFileSync(path.join(destination,n),c,{mode:0o600});
  fs.mkdirSync(path.join(destination,'visual'),{recursive:true,mode:0o700});
  for(const a of s.images)fs.copyFileSync(path.join(dir(r),'visual',a.name),path.join(destination,'visual',a.name));
}
export function approve(r,expected){
  const s=get(r);verifyImages(r,s);
  if(s.status!=='review'||!s.proposal||digest(s)!==expected)throw Error('Review and approve the exact current proposal digest');
  s.approved={digest:expected,oracles:s.proposal,at:new Date().toISOString()};s.active=false;s.session=null;s.progress={};s.status='approved';s.history.push({type:'approved',digest:expected,at:s.approved.at});
  materialize(r,s,path.join(dir(r),'approved'));save(r,s);return s;
}
export function exportPackage(r,target){
  const s=get(r);if(!s.approved)throw Error('No approved package');verifyApproved(r,s);
  if(fs.existsSync(target))throw Error('Export destination must not exist');materialize(r,s,target);
}
export function verifyApproved(r,s){
  if(!s.approved||s.approved.digest!==digest({...s,proposal:s.approved.oracles}))throw Error('Approved contract metadata changed');
  verifyImages(r,s);
  const destination=path.join(dir(r),'approved');const {f,a}=markdown(s,s.approved.oracles);
  for(const [name,expected] of Object.entries({'functional.md':f,'adversarial.md':a,'intent.md':s.intent,'environment.md':s.environment,'handoff.md':handoff(s)}))if(fs.readFileSync(path.join(destination,name),'utf8')!==expected)throw Error('Approved contract changed: '+name);
  for(const a of s.images)if(hash(fs.readFileSync(path.join(destination,'visual',a.name)))!==a.sha)throw Error('Approved image changed: '+a.name);
}
export function activate(r){const s=get(r);if(!s.approved||s.approved.digest!==digest(s)||!['approved','paused','blocked','waiting for session'].includes(s.status))throw Error('Approve the current contracts or pause first');verifyApproved(r,s);s.active=true;s.session=null;s.status='waiting for session';s.stalls=0;s.lastTurn=null;save(r,s);}
export function pause(r){const s=get(r);if(!s.active)return;s.active=false;s.session=null;s.status='paused';save(r,s);}
