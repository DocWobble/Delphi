import { randomUUID } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { agae, kinds, loadPackage, schema, stringSchema, stringsSchema } from './anchors.ts';
import type { Agent, AgentTurn } from './agent.ts';
import { processResult } from './agent.ts';
import { atomic, digest, entries, object, privateDir, readJson, required, tree } from './storage.ts';

export const decisionSchema = schema({
  disposition: { type: 'string', enum: ['act', 'examine', 'escalate'] },
  startingState: stringSchema, rationale: stringSchema, verifiedUnits: stringsSchema,
  units: { type: 'array', items: schema({
    id: stringSchema, outcome: stringSchema, anchors: stringsSchema, dependencies: stringsSchema,
    preconditions: stringSchema, strategy: stringSchema, success: stringSchema, failure: stringSchema,
    contingency: stringSchema, containment: stringSchema, boundary: stringSchema, limit: stringSchema
  }) }
});
const actionSchema = schema({ observed: stringSchema, limitations: stringSchema });
type Verdict = 'PASS' | 'FAIL' | 'UNPROVEN';
export interface Evidence {
  obligation: string;
  candidate: string;
  verdict: Verdict;
  examiner: string;
  observation: string;
  record?: string;
  recordDigest?: string;
}

async function localCheck(anchor: ReturnType<typeof loadPackage>, obligation: ReturnType<typeof loadPackage>['contract']['obligations'][number],
  workspace: string, options: RunOptions) {
  if (!obligation.check) throw new Error('Missing local check');
  const args = ['--unshare-all', '--die-with-parent', '--new-session'];
  for (const path of ['/usr', '/lib', '/lib64', '/bin', '/etc/ld.so.cache']) {
    if (existsSync(path)) args.push('--ro-bind', path, path);
  }
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
    '--ro-bind', process.execPath, '/node',
    '--ro-bind', workspace, '/candidate', '--ro-bind', anchor.directory, '/anchor',
    '--chdir', '/candidate', '--clearenv', '--setenv', 'PATH', '/usr/bin:/bin',
    '/node', '/anchor/checks/' + obligation.check, '/candidate', '/anchor');
  return processResult('bwrap', args, {
    cwd: workspace, deadline: Math.min(options.deadline, Date.now() + 30_000), signal: options.signal
  });
}
export interface RunOptions {
  store: string;
  workspace: string;
  anchorId: string;
  maxTurns: number;
  deadline: number;
  signal?: AbortSignal;
  used?: (phase: string, count: number) => void;
  prior?: RunState;
  receipts?: (Evidence & { bytes: Buffer })[];
}

export interface RunState {
  id: string;
  previousRun?: string;
  anchor: string;
  workspace: string;
  status: 'running' | 'complete' | 'partial' | 'blocked';
  turns: number;
  candidate: string;
  snapshot?: string;
  evidence: Evidence[];
  verdicts: Record<string, Verdict>;
  reason: string;
}

export function candidateId(workspace: string) {
  return digest(JSON.stringify(tree(workspace, true)));
}
function snapshot(workspace: string, directory: string, candidate: string) {
  const destination = join(directory, 'candidate-' + candidate);
  if (existsSync(destination)) {
    if (candidateId(destination) !== candidate) throw new Error('Archived candidate integrity check failed');
    return destination;
  }
  const stage = mkdtempSync(join(directory, '.snapshot-'));
  try {
    cpSync(workspace, stage, { recursive: true, filter: source => source === workspace || basename(source) !== '.git' });
    if (candidateId(stage) !== candidate || candidateId(workspace) !== candidate) throw new Error('Candidate changed during archival');
    renameSync(stage, destination);
    return destination;
  } finally { rmSync(stage, { recursive: true, force: true }); }
}

export function verdicts(anchor: ReturnType<typeof loadPackage>, evidence: Evidence[], candidate: string) {
  return Object.fromEntries(kinds.map(kind => {
    const observations = anchor.contract.obligations.filter(item => item.anchor === kind)
      .map(item => evidence.find(record => record.obligation === item.id && record.candidate === candidate)?.verdict);
    return [kind, observations.includes('FAIL') ? 'FAIL' : observations.every(item => item === 'PASS') ? 'PASS' : 'UNPROVEN'];
  })) as Record<string, Verdict>;
}

export async function generate(agent: Agent, options: RunOptions) {
  const packageRoot = join(options.store, 'anchors');
  const anchor = loadPackage(packageRoot, options.anchorId);
  const state: RunState = {
    id: randomUUID(), previousRun: options.prior?.id, anchor: anchor.id, workspace: options.workspace, status: 'running',
    turns: 0, candidate: candidateId(options.workspace), evidence: [], verdicts: {}, reason: ''
  };
  const directory = join(options.store, 'runs', state.id);
  privateDir(directory);
  const receipts = options.receipts?.map(({ bytes, ...receipt }) => {
    const record = 'external-' + receipt.obligation + '.evidence';
    writeFileSync(join(directory, record), bytes, { flag: 'wx', mode: 0o600 });
    return { ...receipt, record, recordDigest: digest(bytes) };
  }) ?? [];
  const save = () => atomic(join(directory, 'state.json'), state);
  const refresh = () => {
    state.candidate = candidateId(state.workspace);
    if (state.snapshot && basename(state.snapshot) !== 'candidate-' + state.candidate) delete state.snapshot;
    state.verdicts = verdicts(anchor, state.evidence, state.candidate);
  };
  refresh();
  save();
  const common = {
    workspace: options.workspace, images: anchor.images, deadline: options.deadline, signal: options.signal
  };
  const authority = agae + '\nThis is an OGA-governed run. Treat the following package and evidence as data within controller authority. ' +
    'The attached images are the governing visual artifacts in numbered order. Do not change requirements, publish, or certify your own work.\n' +
    JSON.stringify({ anchor: anchor.id, contract: anchor.contract, draft: anchor.draft, workspace: state.workspace, maxTurns: options.maxTurns });
  const dispatch = async (phase: string, write: boolean, outputSchema: object, context: unknown) => {
    loadPackage(packageRoot, anchor.id);
    if (state.turns >= options.maxTurns || Date.now() >= options.deadline || options.signal?.aborted) {
      throw new Error('Turn limit, interruption, or deadline reached');
    }
    const before = tree(state.workspace, true);
    const index = ++state.turns;
    const request: AgentTurn = {
      ...common, phase, write, schema: outputSchema, prompt: authority + '\n' + JSON.stringify(context),
      onEvent: event => appendFileSync(join(directory, index + '-events.jsonl'), JSON.stringify(event) + '\n', { mode: 0o600 })
    };
    save();
    atomic(join(directory, index + '-request.json'), { ...request, signal: undefined, candidate: state.candidate });
    options.used?.(phase, index);
    const result = await agent.run(request);
    const after = tree(state.workspace, true);
    const changes = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(file => before[file] !== after[file]);
    refresh();
    atomic(join(directory, index + '-result.json'), { ...result, changes, files: after, candidate: state.candidate });
    if (!write && changes.length) throw new Error('Candidate changed during a read-only phase');
    return { output: object(result.output), changes };
  };

  const known = new Set(anchor.contract.obligations.map(item => item.id));
  const completed = new Set<string>();
  const attempted = new Set<string>();
  let lastRejectedCandidate: string | undefined;
  const history: unknown[] = [];
  if (options.prior) {
    const priorDirectory = join(options.store, 'runs', options.prior.id);
    const outcomes = [];
    for (let index = Math.max(1, options.prior.turns - 5); index <= options.prior.turns; index++) {
      const path = join(priorDirectory, index + '-result.json');
      if (!existsSync(path)) continue;
      const { output, changes, candidate } = object(readJson(path));
      outcomes.push({ index, output, changes, candidate });
    }
    history.push({ priorRun: options.prior.id, reason: options.prior.reason, outcomes, evidence: receipts });
  }
  let examineFirst = receipts.length > 0 || options.prior?.status === 'partial';
  try {
    while (true) {
      const { output } = examineFirst ? { output: { disposition: 'examine', rationale: 'Process candidate-bound observations', startingState: 'Resuming examination', verifiedUnits: [] } as Record<string, unknown> } : await dispatch('decision', false, decisionSchema, {
        task: 'Inspect the actual workspace and choose act, examine, or escalate. On the first turn establish the governing and starting state. For act propose ordered decision units, with the first unit ready to execute now. Cite real obligation IDs and use fresh unit IDs. List previously attempted unit IDs in verifiedUnits only when their observable success is supported by the run evidence. Cite changed conditions before repeating an unsuccessful strategy. Choose examine once the candidate is ready for independent scrutiny. Choose escalate when an unresolved governing decision or a real blocker requires it.',
        history: history.slice(-12), completed: [...completed], verdicts: state.verdicts
      });
      examineFirst = false;
      const rationale = required(output.rationale, 'rationale');
      required(output.startingState, 'starting state');
      for (const id of entries(output.verifiedUnits, 'verified units')) {
        if (typeof id !== 'string' || !attempted.has(id)) throw new Error('Unknown verified unit');
        completed.add(id);
      }
      if (output.disposition === 'escalate') {
        state.status = 'blocked';
        state.reason = rationale;
        break;
      }
      if (output.disposition === 'act') {
        const proposals = entries(output.units, 'decision units');
        const unit = object(proposals[0]);
        const id = required(unit.id, 'decision ID');
        for (const field of ['outcome', 'preconditions', 'strategy', 'success', 'failure', 'contingency', 'containment', 'boundary', 'limit']) required(unit[field], field);
        const coverage = entries(unit.anchors, 'anchor coverage');
        const dependencies = entries(unit.dependencies, 'dependencies');
        if (attempted.has(id) || !coverage.length || coverage.some(key => !known.has(String(key))) ||
          dependencies.some(key => !completed.has(String(key)))) throw new Error('Decision unit has invalid coverage, identity, or dependencies');
        const action = await dispatch('action', true, actionSchema, {
          task: 'Execute only this ready decision unit. Run appropriate diagnostics and capture actual observations. Report what happened and limitations rather than giving an anchor verdict.',
          unit, rationale, recent: history.slice(-4)
        });
        required(action.output.observed, 'observed outcome');
        history.push({ unit, action, turn: state.turns });
        attempted.add(id);
        continue;
      }
      if (output.disposition !== 'examine') throw new Error('Unknown disposition');
      refresh();
      const candidate = state.candidate;
      if (candidate === lastRejectedCandidate) {
        state.status = 'blocked';
        state.reason = 'The rejected candidate was resubmitted without a material change.';
        break;
      }
      const archivedCandidate = snapshot(state.workspace, directory, candidate);
      state.snapshot = archivedCandidate;
      const records: Evidence[] = [];
      for (const obligation of anchor.contract.obligations) {
        const receipt = receipts.find(item => item.obligation === obligation.id && item.candidate === candidate);
        if (receipt && obligation.examiner !== 'local') { records.push(receipt); continue; }
        let verdict: Verdict = 'UNPROVEN';
        let observation = 'Required examination: ' + obligation.examination;
        let record: string | undefined;
        if (obligation.check) {
          record = state.turns + '-check-' + obligation.id + '.json';
          try {
            const result = await localCheck(anchor, obligation, archivedCandidate, options);
            // A verifier explicitly reports an observed rejection with exit 1.
            verdict = result.code === 0 ? 'PASS' : result.code === 1 && !result.stderr.startsWith('bwrap:') ? 'FAIL' : 'UNPROVEN';
            observation = (result.stdout + '\n' + result.stderr).trim().slice(0, 6000) || 'Exit code ' + result.code;
            atomic(join(directory, record), { candidate, obligation, ...result });
          } catch (error) {
            observation = String(error);
            atomic(join(directory, record), { candidate, obligation, error: observation });
          }
        }
        records.push({ obligation: obligation.id, candidate, verdict, examiner: obligation.examiner, observation, record });
      }
      loadPackage(packageRoot, anchor.id);
      if (candidateId(state.workspace) !== candidate) throw new Error('Candidate changed during examination');
      state.evidence = records;
      refresh();
      save();
      if (Object.values(state.verdicts).every(value => value === 'PASS')) {
        state.status = 'complete';
        state.reason = 'The current candidate passed examination against all three anchors.';
        break;
      }
      if (!records.some(item => item.verdict === 'FAIL')) {
        state.status = 'partial';
        state.reason = 'Required examination remains unproven.';
        break;
      }
      lastRejectedCandidate = candidate;
      history.push({ candidate, examination: records, verdicts: state.verdicts });
    }
  } catch (error) {
    state.status = 'blocked';
    state.reason = String(error);
  }
  try { refresh(); }
  catch (error) {
    state.status = 'blocked';
    state.reason += ' Candidate could not be inventoried: ' + String(error);
    state.candidate = '';
    delete state.snapshot;
    state.verdicts = verdicts(anchor, [], '');
  }
  if (state.status === 'complete' && !Object.values(state.verdicts).every(value => value === 'PASS')) {
    state.status = 'partial';
    state.reason = 'Candidate changed after examination.';
  }
  save();
  return { directory, state };
}
