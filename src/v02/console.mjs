import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {get,digest,approve,feedback,activate,pause,entries,dir} from './project.mjs';
const page=String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Delphi 0.2</title><style>
:root{color-scheme:dark;font:16px system-ui;background:#141819;color:#e3ebe7}body{max-width:900px;margin:auto;padding:28px}h1{font-size:26px}h2{margin-top:30px}h3{font-size:17px}section{background:#1b2323;border:1px solid #394b47;border-radius:8px;padding:20px;margin:15px 0}p{white-space:pre-wrap;line-height:1.55}button{background:#29443d;color:#eef9f3;border:1px solid #53786b;border-radius:5px;padding:10px;margin:5px 5px 5px 0;cursor:pointer}button:disabled{opacity:.4;cursor:default}textarea{width:100%;box-sizing:border-box;min-height:90px;padding:10px}small{color:#a7bcb5}img{max-width:100%;display:block;margin:12px 0}li{margin:12px 0}strong{color:#9bdfb7}#notice{color:#ffce87}</style>
<h1>Δ Delphi <small>0.2 / project</small></h1><div id="notice" role="status"></div><div id="head"></div><section><h2>Original intent</h2><p id="intent"></p><h2>Environment</h2><p id="environment"></p><div id="images"></div></section><section id="review"><h2>Oracle proposal</h2><div id="oracles"></div><label for="feedback">Feedback on the proposal</label><textarea id="feedback"></textarea><button id="revise">Request revision</button><button id="approve">Approve these exact oracles</button><p id="revision"></p></section><section><h2>Realization status</h2><small>Agent-reported observations; not independent certification.</small><div id="status"></div><button id="activate">Enable coaching</button><button id="pause">Pause coaching</button><p id="guidance"></p><p>Approve in the active Codex conversation for immediate building, or approve here and let the existing builder read the approved state. One-time user hooks enable continuation. No agent process is launched by this dashboard.</p></section>
<script>
const token=location.pathname.split('/')[1];const base='/'+token;const el=id=>document.getElementById(id);let current;let lastDigest;
function add(parent,tag,text){const n=document.createElement(tag);n.textContent=text;parent.append(n);return n}
async function call(action,body){const r=await fetch(base+'/'+action,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const x=await r.json();if(!r.ok)throw Error(x.error);return x}
async function refresh(){try{current=await call('state');el('head').textContent=current.name+' · '+current.status;el('intent').textContent=current.intent;el('environment').textContent=current.environment;el('revision').textContent=current.feedback.map(x=>x.message).join('\n');if(lastDigest!==current.digest){lastDigest=current.digest;el('oracles').replaceChildren();el('images').replaceChildren();for(const a of current.images){const i=document.createElement('img');i.src=base+'/asset/'+encodeURIComponent(a.name);i.alt=a.name;el('images').append(i)}const p=current.proposal;if(p){add(el('oracles'),'p',p.destination);for(const k of ['functional','adversarial']){add(el('oracles'),'h2',k==='functional'?'Functional journey':'Adversarial encounters');for(const x of p[k]){add(el('oracles'),'h3',x.id+' — '+x.title);add(el('oracles'),'p',x.narrative);if(x.resistance)add(el('oracles'),'p','Successful resistance: '+x.resistance)}if(k==='functional')add(el('oracles'),'p',p.functionalAcceptance)}add(el('oracles'),'h3','Joint acceptance');add(el('oracles'),'p',p.jointAcceptance)}else add(el('oracles'),'p','Ask Codex to use the Delphi skill and generate the proposal.')}
el('approve').disabled=current.status!=='review';el('activate').disabled=!current.canActivate;el('pause').disabled=!current.active;el('status').replaceChildren();for(const x of current.scenes){const p=current.progress[x.id];add(el('status'),'h3',x.id+' — '+x.title+' · '+(p?.state||'pending'));if(p){add(el('status'),'p',p.observation);add(el('status'),'small',p.evidence)}}el('guidance').textContent=current.reason||'';}catch(e){el('notice').textContent=e.message}}
function action(id,route,body){el(id).onclick=async()=>{try{await call(route,body());el('notice').textContent='';if(id==='revise')el('feedback').value='';await refresh()}catch(e){el('notice').textContent=e.message}}}
action('revise','feedback',()=>({message:el('feedback').value}));action('approve','approve',()=>({digest:current.digest}));action('activate','activate',()=>({}));action('pause','pause',()=>({}));refresh();setInterval(refresh,2000);
</script>`;
export async function serve(r){
  const token=crypto.randomBytes(24).toString('hex');
  const server=http.createServer(async(req,res)=>{
    const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
    try{
      const base='/'+token;const u=new URL(req.url,'http://localhost');
      if(u.pathname===base&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"});res.end(page);return;}
      if(!u.pathname.startsWith(base+'/'))return json(404,{error:'Not found'});
      const route=u.pathname.slice(base.length+1);
      if(req.method==='GET'&&route==='state'){const s=get(r);return json(200,{...s,history:undefined,digest:digest(s),scenes:s.approved?entries(s):[],canActivate:!!s.approved&&['approved','paused','blocked','waiting for session'].includes(s.status)&&!s.active});}
      if(req.method==='GET'&&route.startsWith('asset/')){const s=get(r);const name=decodeURIComponent(route.slice(6));if(!s.images.some(x=>x.name===name))return json(404,{error:'No asset'});res.writeHead(200,{'Content-Type':name.endsWith('.png')?'image/png':name.endsWith('.webp')?'image/webp':'image/jpeg','X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});res.end(fs.readFileSync(path.join(dir(r),'visual',name)));return;}
      if(req.method!=='POST'||req.headers['content-type']!=='application/json'||(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host))return json(405,{error:'Not permitted'});
      let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>100000)throw Error('Request too large');}const body=JSON.parse(raw);
      if(route==='approve')approve(r,body.digest);else if(route==='feedback')feedback(r,body.message);else if(route==='activate')activate(r);else if(route==='pause')pause(r);else return json(404,{error:'Not found'});
      json(200,{ok:true});
    }catch(e){json(400,{error:e.message});}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  server.delphiUrl='http://127.0.0.1:'+server.address().port+'/'+token;
  console.log('Open '+server.delphiUrl+' (private local review console). Ctrl-C closes only the dashboard.');
  return server;
}
