import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { entries, object, required, atomic, digest, readJson } from './storage.ts';
import type { Agent } from './agent.ts';
import { agae, oga, schema, stringSchema, stringsSchema } from './anchors.ts';

const choice = (...values: string[]) => ({ type: 'string', enum: values });
const list = (items: object) => ({ type: 'array', items });
const source = schema({ field: choice('intent', 'stress', 'clarification'), excerpt: stringSchema });
const common = { id: stringSchema, source, standard: stringSchema };
const browserStep = schema({
  action: choice('fill', 'click', 'press', 'visible', 'absent', 'text', 'value', 'reload'),
  selector: stringSchema, value: stringSchema
});
const packageSchema = schema({
  visual: list(schema({ ...common, state: stringSchema, viewport: choice('desktop', 'narrow'),
    reference: stringSchema, layout: list(schema({ label: stringSchema, kind: choice('heading','text','input','button','status','panel') })) })),
  functional: list(schema({ ...common, startingState: stringSchema, journey: stringSchema, outcome: stringSchema,
    runner: choice('browser','observer'), steps: list(browserStep), evidence: stringSchema })),
  adversarial: list(schema({ ...common, role: stringSchema, scenario: stringSchema,
    allowed: stringSchema, rejection: stringSchema, evidence: stringSchema, mayVary: stringsSchema })),
  questions: stringsSchema
});

export const probeSchema = list(browserStep);
export interface BrowserStep { action: string; selector: string; value: string }
interface Source { field: 'intent' | 'stress' | 'clarification'; excerpt: string }
interface Item { id: string; source: Source; standard: string }
export interface VisualAnchor extends Item {
  state: string; viewport: 'desktop' | 'narrow'; reference: string; layout: { label: string; kind: string }[];
}
export interface Journey extends Item {
  startingState: string; journey: string; outcome: string; runner: 'browser' | 'observer'; steps: BrowserStep[]; evidence: string;
}
export interface Visit extends Item { role: string; scenario: string; allowed: string; rejection: string; evidence: string; mayVary: string[] }
export interface GeneratedAnchors {
  visual: VisualAnchor[]; functional: Journey[]; adversarial: Visit[];
  questions: string[]; clarification: string; parent?: string;
}

function bounded(value: unknown, field: string, min = 1, max = 12) {
  const items = entries(value, field);
  if (items.length < min || items.length > max) throw new Error('Invalid number of ' + field);
  return items;
}

export function browserSteps(value: unknown): BrowserStep[] {
  return bounded(value, 'browser steps', 0, 30).map(raw => {
    const step = object(raw);
    const action = required(step.action, 'browser action');
    if (!['fill','click','press','visible','absent','text','value','reload'].includes(action) ||
      typeof step.selector !== 'string' || step.selector.length > 300 ||
      typeof step.value !== 'string' || step.value.length > 1000) throw new Error('Invalid browser step');
    if (action !== 'reload' && !step.selector.trim()) throw new Error('Browser operation requires a selector');
    return { action, selector: step.selector, value: step.value };
  });
}

function validate(value: unknown, input: { intent: string; stress: string; clarification: string; mockups: string[] }): GeneratedAnchors {
  const proposed = object(value);
  const ids = new Set<string>();
  function readBase(value: unknown) {
    const item = object(value);
    const id = required(item.id, 'anchor ID');
    if (!/^[A-Za-z0-9_-]{1,48}$/.test(id) || ids.has(id)) throw new Error('Invalid or repeated anchor ID: ' + id);
    ids.add(id);
    const source = object(item.source);
    const field = source.field as Source['field'];
    const excerpt = required(source.excerpt, 'source excerpt');
    if (!['intent','stress','clarification'].includes(field) || !input[field].includes(excerpt)) {
      throw new Error('Anchor ' + id + ' must cite an exact excerpt from the user inputs');
    }
    return { item, base: { id, source: { field, excerpt }, standard: required(item.standard, 'standard') } };
  }
  const visual = bounded(proposed.visual, 'visual states').map((raw): VisualAnchor => {
    const { item, base } = readBase(raw);
    const viewport = item.viewport;
    if (viewport !== 'desktop' && viewport !== 'narrow') throw new Error('Invalid viewport');
    const layout = bounded(item.layout, 'layout blocks', 0).map(raw => {
      const block = object(raw);
      const kind = required(block.kind, 'layout kind');
      const label = block.label;
      if (typeof label !== 'string' || !['heading','text','input','button','status','panel'].includes(kind) || label.length > 160 || !label.trim() && ['heading','button'].includes(kind)) throw new Error('Invalid layout block');
      return { label, kind };
    });
    const reference = item.reference;
    if (typeof reference !== 'string' || (reference && !input.mockups.includes(reference))) throw new Error('Unknown supplied reference');
    if (!reference && !layout.length) throw new Error('A visual state needs a supplied reference or generated layout');
    return { ...base, state: required(item.state, 'visual state'), viewport, reference: reference || 'view-' + base.id + '.png', layout };
  });
  const functional = bounded(proposed.functional, 'functional journeys').map((raw): Journey => {
    const { item, base } = readBase(raw);
    const runner = item.runner;
    if (runner !== 'browser' && runner !== 'observer') throw new Error('Invalid functional examiner');
    const steps = browserSteps(item.steps);
    if (runner === 'browser' && !steps.some(step => ['visible','absent','text','value'].includes(step.action))) {
      throw new Error('A browser journey requires an assertion');
    }
    return { ...base, runner, steps, startingState: required(item.startingState, 'starting state'),
      journey: required(item.journey, 'journey'), outcome: required(item.outcome, 'observable outcome'), evidence: required(item.evidence, 'evidence') };
  });
  const adversarial = bounded(proposed.adversarial, 'examiner visits').map(raw => {
    const { item, base } = readBase(raw);
    return { ...base, role: required(item.role, 'examiner role'), scenario: required(item.scenario, 'visit scenario'),
      allowed: required(item.allowed, 'examiner authority'), rejection: required(item.rejection, 'rejection condition'),
      evidence: required(item.evidence, 'evidence'),
      mayVary: bounded(item.mayVary, 'approved variable journeys', 0).map(id => {
        if (typeof id !== 'string' || !functional.some(journey => journey.id === id && journey.runner === 'browser')) throw new Error('Unknown variable browser journey');
        return id;
      }) };
  });
  const questions = bounded(proposed.questions, 'material questions', 0, 5).map(item => required(item, 'material question'));
  return { visual, functional, adversarial, questions, clarification: input.clarification };
}
const escape = (value: string) => value.replace(/[&<>"']/g, character => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[character]!);

export async function renderVisualReferences(views: VisualAnchor[], destination: string) {
  const generated = views.filter(view => view.reference.startsWith('view-'));
  if (!generated.length) return;
  const browser = await chromium.launch({ executablePath: process.env.DELPHI_CHROMIUM ?? '/opt/google/chrome/chrome' });
  try {
    for (const view of generated) {
      const page = await browser.newPage({ viewport: { width: view.viewport === 'narrow' ? 390 : 960, height: 650 } });
      try {
        await page.setContent('<!doctype html><meta charset=utf-8><style>body{background:#edf1ee;color:#152c29;font:16px system-ui;margin:0;padding:28px}' +
          'main{box-sizing:border-box;margin:auto;max-width:650px;background:#fff;border:1px solid #a8bab3;border-radius:12px;padding:23px}' +
          'div{margin:13px 0;overflow-wrap:anywhere}.heading{font-size:28px;font-weight:750}.input,.panel,.status{min-height:19px;border:1px solid #98ada4;padding:12px;border-radius:5px}' +
          '.input{white-space:pre-wrap}.status{background:#deeee7}.button{background:#226650;color:white;padding:10px 18px;border-radius:5px;width:max-content;max-width:90%}</style><main>' +
          view.layout.map(block => '<div class="' + block.kind + '">' + escape(block.label) + '</div>').join('') + '</main>');
        await page.screenshot({ path: join(destination, view.reference), fullPage: true });
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
}

export async function compileAnchors(agent: Agent, workspace: string, directory: string, clarification = '', parent?: string) {
  const draft = object(readJson(join(directory, 'draft.json')));
  const inputs = object(draft.inputs);
  const mockups = entries(inputs.mockups, 'uploaded mockups').map(value => required(value, 'mockup'));
  const intent = required(inputs.intent, 'intent');
  const stress = required(inputs.stress, 'stress');
  const previous = parent && existsSync(join(directory, 'generated.json'))
    ? readJson(join(directory, 'generated.json')) : undefined;
  const result = await agent.run({
    phase: 'anchor-references', workspace, write: false, images: mockups.map(name => join(directory, name)),
    deadline: Date.now() + 180_000, schema: packageSchema,
    prompt: 'You are Delphi’s governing reference compiler. No shell or files are needed. Preserve user inputs, imagine the finished artifact surviving credible scrutiny, and turn the three supplied OGA briefs into references for that same outcome. Do not claim it already exists or passed anything. Every anchor cites a SHORT VERBATIM excerpt of its source field. For visual states use an exact uploaded filename, or reference="" and a declarative sequence of blocks with nonempty headings and button labels we render into a mockup. Specify critical desktop and narrow states as applicable. ' +
      'For browser projects use a browser journey starting from fresh / at index.html, with actual user actions and observable assertions. Steps are CSS selectors, flat action and value strings. Use explicit stable semantic selectors it is reasonable to require from a builder (e.g. [aria-label="…"] or [data-delphi="…"]); explain them in the journey. Supported actions: fill, click, press, visible, absent, text (normalized exact text), value (exact value), reload (empty selector). For evidence unavailable here choose observer and [] steps. ' +
      'Create independent examiner visits with realistic scope, concrete rejection standards and discretion to choose fresh inputs and probe beyond scripted journeys. mayVary lists browser journey IDs for which the visit is explicitly authorized to substitute fresh fill inputs while keeping every other step and assertion unchanged; use [] when that would change the correct result. On revision retain unaffected IDs, references, and governing choices from the previous proposal. Change only what is necessary to account for the correction, and resolve any resulting contradictions. Question only material ambiguities that prevent sound approval. Ignore runner metadata and operational audit issues.\n' +
      JSON.stringify({ intent, stress, clarification, mockups, brief: draft.brief, previous })
  });
  const stage = mkdtempSync(join(directory, '.visuals-'));
  try {
    const generated = validate(result.output, { intent, stress, clarification, mockups });
    if (parent) generated.parent = parent;
    await renderVisualReferences(generated.visual, stage);
    for (const name of readdirSync(stage)) renameSync(join(stage, name), join(directory, name));
    atomic(join(directory, 'compilation-transcript.json'), result);
    atomic(join(directory, 'generated.json'), generated);
    return generated;
  } catch (error) {
    atomic(join(directory, 'failed-compilation-transcript.json'), result);
    throw error;
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

export function reviewDigest(directory: string) {
  const compiled = readFileSync(join(directory, 'generated.json'));
  const generated = JSON.parse(compiled.toString()) as GeneratedAnchors;
  const draft = readFileSync(join(directory, 'draft.json'));
  const inputs = object(object(JSON.parse(draft.toString())).inputs);
  const mockups = entries(inputs.mockups, 'mockups').map(item => required(item, 'mockup'));
  const hash = createHash('sha256').update(compiled).update(draft)
    .update(readFileSync(new URL('./browser-journey.mjs', import.meta.url)))
    .update(readFileSync(join(directory, 'draft-transcript.json')))
    .update(readFileSync(join(directory, 'compilation-transcript.json')))
    .update(oga).update(agae);
  for (const name of [...new Set([...mockups, ...generated.visual.map(view => view.reference)])].sort()) {
    if (!/^(view-[A-Za-z0-9_-]+\.png|mockup-\d+\.(png|jpg))$/.test(name)) throw new Error('Invalid visual reference');
    hash.update(name).update(digest(readFileSync(join(directory, name))));
  }
  return hash.digest('hex');
}

export function generatedContract(directory: string) {
  const generated = readJson(join(directory, 'generated.json')) as GeneratedAnchors;
  if (generated.questions.length) throw new Error('Resolve material questions before approving the package');
  const draft = object(readJson(join(directory, 'draft.json')));
  return {
    intendedResult: required(object(draft.brief).intendedResult, 'intended result'),
    obligations: [
      ...generated.visual.map(view => ({
        id: view.id, anchor: 'visual', standard: view.standard, examiner: 'Visual observer',
        examination: 'Compare ' + view.state + ' at ' + view.viewport + ' with ' + view.reference
      })),
      ...generated.functional.map(journey => ({
        id: journey.id, anchor: 'functional', standard: journey.standard,
        examiner: journey.runner === 'browser' ? 'generated-browser' : 'Functional observer',
        examination: [journey.startingState, journey.journey, journey.outcome, journey.evidence].join('\n')
      })),
      ...generated.adversarial.map(visit => ({
        id: visit.id, anchor: 'adversarial', standard: visit.standard, examiner: 'codex',
        examination: [visit.role, visit.scenario, 'Allowed: ' + visit.allowed, 'Reject when: ' + visit.rejection, 'Evidence: ' + visit.evidence].join('\n')
      }))
    ]
  };
}
