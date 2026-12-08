const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name=delphi-token]').content;
const base = '/api/v1';
let selected, current, anchor, stream, draftId;
let refreshTimer;
const seen = new Set();
const labels = {
  'run.created':'Run created', 'run.started':'Controller started', 'agent.dispatched':'Agent dispatched',
  'agent.activity':'Agent tool activity', 'decision.recorded':'Decision recorded', 'decision.examining':'Examination selected',
  'action.observed':'Action observed', 'candidate.archived':'Candidate archived', 'examiner.started':'Examiner started',
  'examiner.observed':'Examination observed', 'candidate.examined':'Candidate examined', 'candidate.rejected':'Candidate rejected',
  'run.paused':'Paused', 'run.recovered':'Checkpoint recovered', 'run.complete':'Completed',
  'run.partial':'Awaiting evidence', 'run.blocked':'Blocked', 'run.stopped':'Stopped'
};
const text = (id, value) => { $(id).textContent = value ?? ''; };
function node(tag, value) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  return element;
}
function notice(value) { text('notice', value); $('notice').hidden = !value; }
async function api(path, data) {
  const response = await fetch(base + path, data === undefined ? undefined : {
    method:'POST', headers:{'Content-Type':'application/json','X-Delphi-Token':token}, body:JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
function attempt(operation) {
  return async event => {
    event?.preventDefault();
    notice('');
    try { await operation(event); }
    catch (error) { notice(error.message); }
  };
}
function artifact(name) { return base + '/runs/' + selected + '/artifact?name=' + encodeURIComponent(name); }
function image(target, url, label) {
  const figure = node('figure');
  const img = node('img'); img.src = url; img.alt = label; img.loading = 'lazy';
  figure.append(img, node('figcaption', label));
  target.append(figure);
}
async function list() {
  const runs = await api('/runs');
  $('runs').replaceChildren(...runs.map(run => {
    const button = node('button', (run.name || run.id.slice(0,8)) + ' · ' + run.status);
    if (run.id === selected) button.setAttribute('aria-current','true');
    button.onclick = attempt(() => select(run.id));
    return button;
  }));
}
async function setup() {
  stream?.close();
  selected = undefined;
  $('run').hidden = true;
  $('setup').hidden = false;
  const anchors = await api('/anchors');
  const select = $('create').elements.anchor;
  const previous = select.value;
  select.replaceChildren(...anchors.map(item => new Option(item.title.slice(0,105) + ' · ' + item.id.slice(0,8), item.id)));
  if (anchors.some(item => item.id === previous)) select.value = previous;
  await list();
}
function updateClock() {
  const deadline = current?.limits?.deadline;
  text('clock', !deadline ? '—' : Math.ceil((deadline < 0 ? -deadline : Math.max(0,deadline-Date.now())) / 1000) + ' s');
}
async function refresh(id) {
  const data = await api('/runs/' + id);
  if (selected !== id) return;
  current = data;
  const state = current.state;
  if (anchor?.id !== state.anchor) anchor = await api('/anchors/' + state.anchor);
  if (selected !== id) return;
  const purpose = anchor.contract.intendedResult;
  const first = purpose.split(/(?<=[.!?])\s/)[0];
  text('title', state.name || (first.length < 72 ? first : 'Run ' + id.slice(0,8)));
  text('purpose', purpose);
  text('status', state.status);
  text('run-id', state.id);
  text('anchor-id', state.anchor.slice(0,12)); $('anchor-id').title = state.anchor;
  text('candidate', state.candidate?.slice(0,12)); $('candidate').title = state.candidate;
  text('budget', current.allowance ? current.allowance.spent + ' / ' + current.allowance.cap + ' total' :
    state.turns + (current.limits ? ' / ' + current.limits.turns : ' used'));
  updateClock();
  text('reason', state.reason);
  for (const button of ['start','stop','pause','examine','review']) $(button).disabled =
    current.legacy || ['complete','stopped'].includes(state.status) ||
    (['start','examine','review'].includes(button) && (current.active || state.status === 'running')) || (button === 'pause' && state.status !== 'running');
  $('review').hidden = current.legacy || !state.snapshot || !anchor.contract.obligations.some(item => item.examiner === 'codex' &&
    !state.evidence.some(result => result.obligation === item.id && result.candidate === state.candidate && result.record));
  $('export').hidden = current.legacy || current.active || state.status === 'running';
  $('export').href = base + '/runs/' + id + '/export';
  $('obligations').replaceChildren(...anchor.contract.obligations.map(item => {
    const observation = state.evidence.find(record => record.obligation === item.id && record.candidate === state.candidate);
    const article = node('article');
    const line = node('div', item.anchor + ' · ' + item.id);
    line.append(node('strong', observation?.verdict ?? 'UNPROVEN'));
    article.append(line, node('p', item.standard), node('small', item.examiner), node('p', observation?.observation ?? item.examination));
    if (observation?.record && !current.legacy) {
      const link = node('a','View evidence'); link.href = artifact(observation.record); article.append(link);
    }
    return article;
  }));
  const options = anchor.contract.obligations.filter(item => !['local','browser'].includes(item.examiner));
  $('receipt').hidden = current.legacy || current.active || !state.snapshot || !['partial','blocked','paused'].includes(state.status) || !options.length;
  const selection = $('receipt').elements.obligation;
  if (selection.options.length !== options.length || options.some((item,i) => selection.options[i]?.value !== item.id)) {
    selection.replaceChildren(...options.map(item => new Option(item.id + ' · ' + item.examiner, item.id)));
  }
  $('mockups').replaceChildren();
  anchor.images.forEach(name => image($('mockups'), base + '/anchors/' + anchor.id + '?asset=' + encodeURIComponent(name), name));
  $('previews').replaceChildren();
  $('files').replaceChildren();
  for (const name of current.artifacts ?? []) {
    if (name.endsWith('.png') && name.includes(state.candidate)) image($('previews'), artifact(name), name.split('/').at(-1));
    const link = node('a',name); link.href = artifact(name);
    const item = node('li'); item.append(link); $('files').append(item);
  }
}
async function select(id) {
  stream?.close();
  selected = id;
  seen.clear();
  location.hash = id;
  $('setup').hidden = true;
  $('run').hidden = false;
  $('events').replaceChildren();
  text('activity','Loading run');
  await refresh(id);
  await list();
  if (current.legacy) { text('activity','Read-only historical run'); return; }
  stream = new EventSource(base + '/runs/' + id + '/events');
  stream.onopen = () => text('connection','Live');
  stream.onerror = () => text('connection','Reconnecting');
  stream.onmessage = ({data}) => {
    if (selected !== id) return;
    const event = JSON.parse(data);
    if (seen.has(event.sequence)) return;
    seen.add(event.sequence);
    const label = labels[event.type] ?? event.type;
    const detail = event.data;
    const summary = node('summary');
    summary.append(node('time',new Date(event.time).toLocaleTimeString()), document.createTextNode(label +
      (detail.phase || detail.obligation ? ' · ' + (detail.phase ?? detail.obligation) : '')));
    const row = node('details');
    row.append(summary);
    if (event.type === 'decision.recorded' && detail.units?.[0]) {
      const unit = detail.units[0];
      row.append(node('h3',unit.outcome),node('p',detail.rationale));
      const list = node('dl');
      for (const [title,value] of Object.entries({
        'Anchor obligations':unit.anchors.join(', '), 'Approach':unit.strategy, 'Success signal':unit.success,
        'Failure signal':unit.failure, 'Contingency':unit.contingency
      })) list.append(node('dt',title),node('dd',value));
      row.append(list);
    } else if (detail.observation || detail.rationale || detail.reason || detail.output?.observed) {
      row.append(node('p',detail.observation || detail.rationale || detail.reason || detail.output?.observed));
    }
    for (const [name,file] of [['View trace',detail.trace],['View diff',detail.patch],['View evidence',detail.record]]) {
      if (file) { const link = node('a',name); link.href = artifact(file); row.append(link); }
    }
    const raw = node('details'); raw.append(node('summary','Event data'),node('pre',JSON.stringify(detail,null,2)));
    row.append(raw);
    const item = node('li'); item.append(row); $('events').prepend(item);
    text('activity', label + (detail.phase ? ' · ' + detail.phase : ''));
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh(id).catch(error => notice(error.message)), 180);
  };
}
const bytes = file => new Promise((resolve,reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});
$('new').onclick = attempt(setup);
for (const action of ['start','pause','stop','examine','review']) $(action).onclick = attempt(async () => {
  await api('/runs/' + selected + '/' + action, {});
  await refresh(selected);
});
document.querySelectorAll('[data-pane]').forEach(button => {
  button.onclick = () => document.querySelectorAll('[data-pane]').forEach(current => {
    $(current.dataset.pane).hidden = current !== button;
    current.setAttribute('aria-pressed', String(current === button));
  });
});
$('create').onsubmit = attempt(async event => {
  const {id} = await api('/runs', Object.fromEntries(new FormData(event.target)));
  await select(id);
});
$('receipt').onsubmit = attempt(async event => {
  const form = new FormData(event.target);
  const state = current.state;
  await api('/runs/' + selected + '/receipt', {...Object.fromEntries(form), confirm:form.has('confirm'),
    anchor:state.anchor, candidate:state.candidate, bytes:await bytes(form.get('evidence'))});
  event.target.reset();
});
$('draft').onsubmit = attempt(async event => {
  const data = new FormData(event.target);
  const result = await api('/drafts', {...Object.fromEntries(data), images:await Promise.all(data.getAll('images').map(bytes))});
  draftId = result.id;
  text('draft-progress','Drafting anchor briefs');
  async function poll() {
    if (draftId !== result.id) return;
    const item = await api('/drafts/' + result.id);
    if (item.status === 'running') { setTimeout(() => poll().catch(error => notice(error.message)),800); return; }
    if (!item.draft) { text('draft-progress',item.error ?? 'Draft interrupted'); return; }
    text('draft-progress','Review the three briefs and resolve outstanding issues');
    const brief = item.draft.brief;
    $('brief').replaceChildren(...['visual','functional','adversarial','unresolved'].map(name => {
      const detail = node('details'); detail.open = name === 'unresolved';
      detail.append(node('summary',name),node('p',Array.isArray(brief[name]) ? brief[name].join(' · ') : brief[name]));
      return detail;
    }));
    $('draft-images').replaceChildren();
    item.draft.inputs.mockups.forEach(name => image($('draft-images'), base + '/drafts/' + result.id + '?asset=' + encodeURIComponent(name), name));
    const anchors = await api('/anchors');
    $('compare-anchor').replaceChildren(new Option('Select a baseline', ''), ...anchors.map(item => new Option(item.title.slice(0,105) + ' · ' + item.id.slice(0,8), item.id)));
    $('anchor-diff').hidden = true;
    $('establish').hidden = false;
    $('establish').elements.references.value = JSON.stringify({intendedResult:brief.intendedResult,resolutions:brief.unresolved.map(()=>''),
      obligations:['visual','functional','adversarial'].map(kind => ({id:kind,anchor:kind,standard:'',examination:'',examiner:'operator'}))},null,2);
    $('create').elements.trial.value = item.metadata.trial ?? '';
  }
  await poll();
});
$('compare-anchor').onchange = attempt(async () => {
  const id = $('compare-anchor').value;
  $('anchor-diff').hidden = !id;
  if (!id) return;
  const baseline = await api('/anchors/' + id);
  const proposed = JSON.parse($('establish').elements.references.value);
  const old = new Map(baseline.contract.obligations.map(item => [item.id,item]));
  const next = new Map(proposed.obligations.map(item => [item.id,item]));
  const differences = [];
  if (proposed.intendedResult !== baseline.contract.intendedResult) differences.push('Intended result changed');
  for (const [key,item] of next) {
    const before = old.get(key);
    if (!before) differences.push('+ ' + key);
    else if (['anchor','standard','examination','examiner','check'].some(field => item[field] !== before[field])) differences.push('~ ' + key);
  }
  for (const key of old.keys()) if (!next.has(key)) differences.push('− ' + key);
  text('anchor-diff', (differences.length ? differences.join('\n') : 'Obligation text matches.') + '\nReview both packages’ mockup and examiner files before approving.');
});
$('establish').onsubmit = attempt(async event => {
  const data = new FormData(event.target);
  const checks = await Promise.all(data.getAll('checks').filter(file => file.name).map(async file => ({name:file.name,bytes:await bytes(file)})));
  const result = await api('/drafts/' + draftId + '/establish', {references:JSON.parse(data.get('references')),checks,approve:data.has('approved')});
  await setup();
  $('create').elements.anchor.value = result.anchor;
  notice('Anchor package established: ' + result.anchor.slice(0,12));
});
setInterval(updateClock,1000);
attempt(async () => {
  if (/^#[0-9a-f-]{36}$/.test(location.hash)) await select(location.hash.slice(1));
  else await setup();
})();
