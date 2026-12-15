// Pure turn-end coaching: no subprocess, tool gates, tests, or provider calls.
export function parseReport(message){
  const m=typeof message==='string'&&message.match(/<delphi-report>\s*([\s\S]*?)\s*<\/delphi-report>\s*$/);
  if(!m)return null;
  try{const r=JSON.parse(m[1]);if(!r||!Array.isArray(r.updates)||typeof r.blocker!=='string'||typeof r.next!=='string'||typeof r.finalReview!=='boolean')return null;return r;}catch{return null;}
}
const str=x=>typeof x==='string'&&x.trim();
export function coach(s,scenes,message){
  const report=parseReport(message);
  const ids=new Set(scenes.map(x=>x.id));
  const valid=report&&report.updates.every(x=>x&&ids.has(x.id)&&['pending','working','demonstrated','contradicted'].includes(x.state)&&typeof x.observation==='string'&&typeof x.evidence==='string')&&new Set(report.updates.map(x=>x.id)).size===report.updates.length;
  let changed=false;
  if(valid){
    for(const x of report.updates){
      const next={state:x.state,observation:x.observation,evidence:x.evidence};
      if(x.state==='demonstrated'&&(!str(x.observation)||!str(x.evidence)))next.state='working';
      if(JSON.stringify(s.progress[x.id])!==JSON.stringify(next))changed=true;
      s.progress[x.id]=next;
    }
  }
  if(valid&&str(report.blocker)){s.status='blocked';s.active=false;s.reason=report.blocker;return {};}
  const remaining=scenes.filter(x=>s.progress[x.id]?.state!=='demonstrated');
  const final=valid&&report.finalReview&&remaining.length===0&&scenes.every(x=>report.updates.some(y=>y.id===x.id&&y.state==='demonstrated'&&str(y.observation)&&str(y.evidence)));
  if(final){s.status='complete';s.active=false;s.reason='Agent reported an integrated demonstration of every approved outcome; inspect evidence for independent assurance.';return {};}
  s.stalls=changed?0:(s.stalls||0)+1;
  if(s.stalls>=2){s.status='paused';s.active=false;s.reason='No new anchor observations in consecutive turn reports; inspect the native session and resume if appropriate.';return {systemMessage:s.reason};}
  s.status='building';
  const focus=remaining.length?remaining.map(x=>x.id+' — '+x.title).join('; '):'Final integrated demonstration of all approved scenes and visits';
  const reason=(!valid?'The last response did not include a valid Delphi observation report. Read the approved handoff and report actual observations. ':'')+
    'Continue toward the approved contracts. Remaining outcomes: '+focus+'. Choose the next useful work yourself; demonstrate the actual product behavior, report evidence and reopen any contradicted outcomes. If a real user decision, authentication or resource blocker prevents progress, report it and stop. Do not substitute a claim or narrow test for an outcome.';
  s.reason=reason;return {decision:'block',reason};
}
