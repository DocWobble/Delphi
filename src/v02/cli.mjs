#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {init,root,get,propose,approve,feedback,markdown,digest,activate,pause,exportPackage,read} from './project.mjs';
import {install} from './hooks.mjs';
import {begin,currentSession,reportProgress} from './session.mjs';
const [cmd,...args]=process.argv.slice(2);
try{
  if(!cmd||cmd==='help'){console.log('Delphi 0.2 — init NAME INTENT_FILE ENVIRONMENT_FILE [MOCKUPS...] | install-skill [--project] [--replace] | compile | propose FILE | review | feedback TEXT | approve DIGEST [--only] | begin | report FILE | export DIR | install-hooks [--user] | activate | pause | show | console');}
  else if(cmd==='install-skill'){
    const home=process.env.HOME||process.env.USERPROFILE;if(!home)throw Error('Home directory unavailable');
    const target=path.join(args.includes('--project')?process.cwd():home,'.agents','skills','delphi');
    if(fs.existsSync(target)){
      if(!args.includes('--replace'))throw Error('Skill already exists at '+target+'; use --replace to update it with a backup.');
      const backup=path.join(path.dirname(path.dirname(target)),'delphi-skill-backups',String(Date.now()));
      fs.mkdirSync(path.dirname(backup),{recursive:true});
      fs.renameSync(target,backup);
      console.log('Previous skill backed up at '+backup);
    }
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.cpSync(fileURLToPath(new URL('../../skills/delphi/',import.meta.url)),target,{recursive:true,errorOnExist:true,force:false});
    console.log('Installed '+target+'. Start Codex normally and invoke $delphi.');
  }else if(cmd==='install-hooks'&&args.includes('--user')){console.log(install(process.cwd(),{user:true})+'\nReview and trust the user hook once with /hooks. It is inert unless a specific session has begun an approved project.');
  }else if(cmd==='init'){console.log(JSON.stringify(init(process.cwd(),args[0],args[1],args[2],args.slice(3)),null,2));}
  else {
    const r=root();
    if(cmd==='compile'){
      const {compile}=await import('./compiler.mjs');
      console.error('Delphi: fresh Codex oracle extrapolation session');
      const result=await compile(r);
      console.log(result.functional+'\n'+result.adversarial+'\nReview digest: '+result.digest);
    }else if(cmd==='propose')console.log(propose(r,read(args[0])));
    else if(cmd==='review'){const s=get(r);if(!s.proposal)throw Error('No proposal yet');const {f,a}=markdown(s);console.log(f+'\n'+a+'\nReview digest: '+digest(s));}
    else if(cmd==='feedback'){feedback(r,args.join(' '));console.log('Feedback recorded. Run delphi compile to extrapolate the revised oracles.');}
    else if(cmd==='approve'){approve(r,args[0]);if(currentSession()&&!args.includes('--only'))console.log(begin(r));else console.log('Approved. Use delphi begin in the builder, or export the contracts.');}
    else if(cmd==='begin')console.log(begin(r));
    else if(cmd==='report'){const raw=read(args[0]);console.log(JSON.stringify(reportProgress(r,'<delphi-report>'+JSON.stringify(raw)+'</delphi-report>'),null,2));}
    else if(cmd==='export'){exportPackage(r,path.resolve(args[0]));console.log('Exported approved contracts.');}
    else if(cmd==='install-hooks'){console.log(install(r)+'\nReview the hooks using /hooks in Codex. Delphi will not change tool permissions.');}
    else if(cmd==='activate'){activate(r);console.log('Coaching armed. Start or resume the native Codex session and ask it to build the approved contracts.');}
    else if(cmd==='pause'){pause(r);console.log('Coaching paused. Codex remains interactive.');}
    else if(cmd==='show')console.log(JSON.stringify(get(r),null,2));
    else if(cmd==='console'){const {serve}=await import('./console.mjs');await serve(r);}
    else throw Error('Unknown command '+cmd);
  }
}catch(e){console.error(e.message);process.exitCode=1;}
