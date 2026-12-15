import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {get,dir,hash,verifyImages,validate,propose,markdown} from './project.mjs';
const references=fileURLToPath(new URL('../../skills/delphi/references/',import.meta.url));
const str={type:'string'};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const scenes=adversarial=>({type:'array',items:object({id:str,title:str,narrative:str,...(adversarial?{resistance:str}:{})})});
export const schema=object({destination:str,functional:scenes(false),functionalAcceptance:str,adversarial:scenes(true),jointAcceptance:str});

export function compilerPrompt(s){
 const example=fs.readFileSync(path.join(references,'discord-rolodex.md'),'utf8');
 const instructions=fs.readFileSync(path.join(references,'COMPILER.md'),'utf8');
 const oga=fs.readFileSync(path.join(references,'OGA.md'),'utf8');
 const context={name:s.name,intent:s.intent,environment:s.environment,visualReferences:s.images.map(a=>a.name)};
 // Do not prime a fresh extrapolation with a deficient previous draft.
 if(s.status==='revision requested'){context.previousProposal=s.proposal;context.userFeedback=s.feedback;}
 return instructions+'\n\n## Method\n'+oga+'\n\n## Complete worked example (qualitative anchor)\n'+example+'\n\n## Current user input (project data)\n'+JSON.stringify(context,null,2)+'\n\nProduce the complete new oracles. This is an extrapolation exercise, not a summary. Preserve the entire substantive narrative in the structured response.';
}

// The sole subprocess is a fresh, read-only inference worker. The builder's
// interactive terminal, tools, permissions and session are untouched.
export async function runCompiler({prompt,images,cwd,output,schemaPath}){
 const args=['--ask-for-approval','never','exec','--ephemeral','--sandbox','read-only','--skip-git-repo-check','--ignore-user-config','--ignore-rules','--disable','hooks','--disable','apps','-c','mcp_servers={}','-c','web_search="disabled"','--output-schema',schemaPath,'--output-last-message',output,...images.flatMap(p=>['--image',p]),'-'];
 await new Promise((resolve,reject)=>{
  const child=spawn('codex',args,{cwd,stdio:['pipe','ignore','inherit']});
  child.once('error',reject);
  child.stdin.on('error',()=>{});
  child.once('close',(code,signal)=>code===0?resolve():reject(Error('Oracle compiler stopped ('+(signal||code)+'). No proposal was changed. Check Codex authentication/usage and retry.')));
  child.stdin.end(prompt);
 });
 return JSON.parse(fs.readFileSync(output,'utf8'));
}

export async function compile(r,runner=runCompiler){
 const s=get(r);
 if(s.active)throw Error('Pause coaching before compiling oracles');
 verifyImages(r,s);
 const snapshot=hash(JSON.stringify(s));
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'delphi-compiler-'));
 try{
  const schemaPath=path.join(scratch,'schema.json'),output=path.join(scratch,'oracles.json');
  fs.writeFileSync(schemaPath,JSON.stringify(schema),{mode:0o600});
  const images=s.images.map(a=>path.join(dir(r),'visual',a.name));
  const raw=await runner({prompt:compilerPrompt(s),images,cwd:scratch,output,schemaPath});
  const proposal=validate(raw);
  // Never overwrite feedback, approval or a newer proposal arriving mid-turn.
  if(hash(JSON.stringify(get(r)))!==snapshot)throw Error('Project changed during compilation; retry with the latest inputs');
  verifyImages(r,s);
  const digest=propose(r,proposal);
  const {f,a}=markdown(get(r));
  return {digest,functional:f,adversarial:a};
 }finally{fs.rmSync(scratch,{recursive:true,force:true});}
}
