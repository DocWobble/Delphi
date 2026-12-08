const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name=delphi-token]').content;
const base = '/api/v1';
let selected, current, anchor, stream, draftId, proposal, activeTrace;
let refreshTimer;
const seen = new Set();
const labels = {
  'run.created':'Run created', 'run.started':'Controller started', 'agent.dispatched':'Agent dispatched',
  'agent.activity':'Agent tool activity', 'decision.recorded':'Decision recorded', 'decision.examining':'Examination selected',
  'candidate.interim-observation':'Interim evidence', 'action.observed':'Action observed', 'candidate.archived':'Candidate archived', 'examiner.started':'Examiner started',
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
const anchorKinds = [['visual','Visual reference'],['functional','Functional journey'],['adversarial','Adversarial visit']];
function anchorDescription(item, kind, asset) {
  const article = node('article');
  const title = kind === 'visual' ? item.state : kind === 'functional' ? item.journey : item.role;
  article.append(node('h3',title), node('p',item.standard));
  const quote = node('blockquote',item.source.excerpt);
  quote.append(node('cite', 'User ' + item.source.field));
  article.append(quote);
  if (kind === 'visual') image(article,asset(item.reference),item.state + ' · ' + item.viewport);
  else if (kind === 'functional') article.append(node('p',item.startingState),node('p','Expected: ' + item.outcome),node('small',item.evidence));
  else article.append(node('p',item.scenario),node('p','Authority: ' + item.allowed),node('p','Reject when ' + item.rejection),node('small',item.evidence));
  return article;
}
function selectPane(pane) {
  document.querySelectorAll('[data-pane]').forEach(button => {
    $(button.dataset.pane).hidden = button.dataset.pane !== pane;
    button.setAttribute('aria-pressed',String(button.dataset.pane === pane));
  });
}
function traceFor(id) {
  activeTrace = id;
  const label = $('trace-filter');
  label.replaceChildren(document.createTextNode('Showing decisions and examinations for ' + id + ' '));
  const clear = node('button','Show all events');
  clear.onclick = () => {
    activeTrace = undefined;
    label.hidden = true;
    $('events').querySelectorAll('li').forEach(row => { row.hidden = false; });
  };
  label.append(clear);
  label.hidden = false;
  $('events').querySelectorAll('li').forEach(row => { row.hidden = !row.dataset.anchors.split(',').includes(id); });
  selectPane('timeline');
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
  const expectedAsset = name => base + '/anchors/' + anchor.id + '?asset=' + encodeURIComponent(name);
  function withEvidence(article, item) {
    const observation = state.evidence.find(record => record.obligation === item.id && record.candidate === state.candidate);
    const line = node('div',item.id);
    line.append(node('strong',observation?.verdict ?? 'UNPROVEN'));
    article.prepend(line);
    if (observation) article.append(node('p',observation.observation));
    if (observation?.record && !current.legacy) {
      const link = node('a','View evidence'); link.href = artifact(observation.record); article.append(link);
    }
    if (!current.legacy) {
      const trace = node('button','Trace this anchor');
      trace.onclick = () => traceFor(item.id);
      article.append(trace);
    }
    return article;
  }
  $('obligations').replaceChildren(...(anchor.oga ? anchorKinds.map(([kind, title]) => {
    const section = node('section');
    section.append(node('h2',title));
    for (const item of anchor.oga[kind]) section.append(withEvidence(anchorDescription(item,kind,expectedAsset),item));
    if (kind === 'visual') {
      const captures = (current.artifacts ?? []).filter(name => name.endsWith('.png') && name.includes(state.candidate));
      if (captures.length) {
        section.append(node('h3','Current candidate captures'));
        for (const name of captures) image(section,artifact(name),name.split('/').at(-1));
      }
    }
    return section;
  }) : anchor.contract.obligations.map(item => {
    const article = node('article');
    article.append(node('p',item.standard),node('small',item.examiner),node('p',item.examination));
    return withEvidence(article,item);
  })));
  const options = anchor.contract.obligations.filter(item => !['local','browser','generated-browser'].includes(item.examiner));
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
  activeTrace = undefined;
  $('trace-filter').hidden = true;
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
    const item = node('li');
    item.dataset.anchors = [...(detail.units?.flatMap(unit => unit.anchors) ?? []),
      ...(detail.anchors ?? []), ...(detail.obligation ? [detail.obligation] : []),
      ...(detail.findings?.map(finding => finding.obligation) ?? [])].join(',');
    item.hidden = Boolean(activeTrace && !item.dataset.anchors.split(',').includes(activeTrace));
    item.append(row); $('events').prepend(item);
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
  button.onclick = () => selectPane(button.dataset.pane);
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
async function pollDraft(id) {
  if (draftId !== id) return;
  const item = await api('/drafts/' + id);
  $('retry-draft').hidden = !item.error;
  if (['drafting','generating'].includes(item.status)) {
    text('draft-progress',item.status === 'drafting' ? 'Writing OGA briefs' : 'Generating governing references');
    setTimeout(() => pollDraft(id).catch(error => notice(error.message)),800);
    return;
  }
  if (!item.generated) {
    text('draft-progress',item.error ?? 'Draft interrupted');
    $('review-draft').hidden = false;
    $('establish').hidden = true;
    proposal = undefined;
    return;
  }
  proposal = item;
  text('draft-progress',item.generated.questions.length ? 'Answer the material questions before approving' : 'Review the exact package Delphi generated');
  $('brief').replaceChildren(...anchorKinds.map(([kind,title]) => {
    const detail = node('details');
    detail.append(node('summary',title + ' brief'),node('p',item.draft.brief[kind]));
    return detail;
  }));
  $('draft-images').replaceChildren();
  item.draft.inputs.mockups.forEach(name => image($('draft-images'),base + '/drafts/' + id + '?asset=' + encodeURIComponent(name),name));
  $('generated-anchors').replaceChildren(...anchorKinds.map(([kind,title]) => {
    const section = node('section');
    section.append(node('h2',title));
    item.generated[kind].forEach(anchor => section.append(anchorDescription(anchor,kind,name => base + '/drafts/' + id + '?asset=' + encodeURIComponent(name))));
    return section;
  }));
  item.generated.questions.forEach(question => $('generated-anchors').append(node('p',question)));
  $('anchor-diff').hidden = !item.previous;
  if (item.previous) {
    const flatten = record => new Map(anchorKinds.flatMap(([kind]) => record[kind].map(anchor => [anchor.id,anchor])));
    const before = flatten(item.previous), after = flatten(item.generated);
    const diffs = [...after].flatMap(([key,value]) => !before.has(key) ? ['Added ' + key] : JSON.stringify(value) !== JSON.stringify(before.get(key)) ? ['Changed ' + key] : []);
    diffs.push(...[...before.keys()].filter(key => !after.has(key)).map(key => 'Removed ' + key));
    text('anchor-diff',diffs.join(' · ') || 'The correction changed no anchor content.');
  }
  $('review-draft').hidden = false;
  $('establish').hidden = item.generated.questions.length > 0;
  $('establish').elements.approved.checked = false;
  $('create').elements.trial.value = item.metadata.trial ?? '';
}
$('draft').onsubmit = attempt(async event => {
  const data = new FormData(event.target);
  const result = await api('/drafts', {...Object.fromEntries(data),
    images:await Promise.all(data.getAll('images').filter(file => file.size).map(bytes))});
  draftId = result.id;
  sessionStorage.setItem('delphi-draft-id',draftId);
  $('review-draft').hidden = true;
  await pollDraft(draftId);
});
$('retry-draft').onclick = attempt(async () => {
  await api('/drafts/' + draftId + '/retry', {review:proposal?.review});
  await pollDraft(draftId);
});
$('revise').onsubmit = attempt(async event => {
  const data = new FormData(event.target);
  await api('/drafts/' + draftId + '/revise', { clarification:data.get('clarification'), review:proposal?.review });
  event.target.reset();
  $('review-draft').hidden = true;
  await pollDraft(draftId);
});
$('establish').onsubmit = attempt(async event => {
  const data = new FormData(event.target);
  const result = await api('/drafts/' + draftId + '/establish', {review:proposal.review,approve:data.has('approved')});
  await setup();
  $('create').elements.anchor.value = result.anchor;
  sessionStorage.removeItem('delphi-draft-id');
  $('review-draft').hidden = true;
  notice('Anchor package approved · ' + result.anchor.slice(0,12));
});
setInterval(updateClock,1000);
attempt(async () => {
  if (/^#[0-9a-f-]{36}$/.test(location.hash)) await select(location.hash.slice(1));
  else {
    await setup();
    const savedDraft = sessionStorage.getItem('delphi-draft-id');
    if (savedDraft && /^[0-9a-f-]{36}$/.test(savedDraft)) {
      draftId = savedDraft;
      $('draft').closest('details').open = true;
      await pollDraft(draftId);
    }
  }
})();
