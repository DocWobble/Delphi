import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, lstatSync, readFileSync, realpathSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { CodexAgent } from './agent.ts';
import type { Agent } from './agent.ts';
import { loadPackage } from './anchors.ts';
import { examineJob } from './examiners.ts';
import { Journal } from './journal.ts';
import { candidateId, generate, verdicts } from './run.ts';
import type { Evidence, RunCheckpoint } from './run.ts';
import { digest, privateDir, tree } from './storage.ts';

interface Control {
  signal: AbortController;
  desired?: 'paused' | 'stopped';
  task?: Promise<void>;
}
export interface Specification {
  source?: string;
  name?: string;
  anchor: string;
  turns: number;
  seconds: number;
  trial?: string;
}
export interface ManagedCheckpoint extends RunCheckpoint {
  limits: { turns: number; deadline: number; trial?: string };
  review?: { obligation: string; candidate: string };
}
type Receipt = Omit<Evidence, 'record' | 'recordDigest'> & { anchor: string; bytes: Buffer };

export class Controller {
  readonly journal: Journal;
  readonly store: string;
  private agent: Agent;
  private active = new Map<string, Control>();

  constructor(store: string, agent: Agent = new CodexAgent()) {
    this.store = store;
    this.agent = agent;
    this.journal = new Journal(join(store, 'delphi.sqlite'));
  }

  reconcile() {
    for (const record of this.journal.list()) {
      const checkpoint = record as ManagedCheckpoint;
      if (checkpoint.review) {
        const review = checkpoint.review;
        delete checkpoint.review;
        this.journal.record('examiner.interrupted', { ...review, reason: 'Controller restarted before the reviewer reported an outcome.' }, checkpoint);
      }
      if (checkpoint.state.status === 'running') this.reconcileRun(checkpoint);
    }
  }

  private reconcileRun(checkpoint: RunCheckpoint) {
    const { state, dispatch } = checkpoint;
    try {
      const observed = tree(state.workspace, true);
      const before = dispatch?.files ?? {};
      const differences = dispatch ? [...new Set([...Object.keys(before), ...Object.keys(observed)])]
        .filter(path => before[path] !== observed[path]) : [];
      if (dispatch) {
        checkpoint.step = 'decision';
        delete checkpoint.pending;
        delete checkpoint.dispatch;
      }
      state.candidate = candidateId(state.workspace);
      if (dispatch) checkpoint.history.push({ recovery: { phase: dispatch.phase, differences, candidate: state.candidate } });
      if (state.snapshot && basename(state.snapshot) !== 'candidate-' + state.candidate) delete state.snapshot;
      state.verdicts = verdicts(loadPackage(join(this.store, 'anchors'), state.anchor), state.evidence, state.candidate);
      state.status = 'paused';
      state.reason = dispatch ? 'Dispatch outcome unknown. Review workspace changes before resuming.' : 'Restarted at the recorded checkpoint.';
      this.journal.record('run.recovered', { differences, dispatch: dispatch?.phase, reason: state.reason }, checkpoint);
    } catch (error) {
      state.status = 'blocked';
      state.reason = String(error);
      this.journal.record('run.blocked', { error: state.reason }, checkpoint);
    }
  }

  budgetedAgent(trial?: string): Agent {
    return {
      run: turn => {
        if (trial) this.journal.reserve(trial, 6);
        return this.agent.run(turn);
      }
    };
  }

  create(specification: Specification) {
    const anchor = loadPackage(join(this.store, 'anchors'), specification.anchor);
    if (!Number.isInteger(specification.turns) || specification.turns < 1 || specification.turns > 100 ||
      !Number.isInteger(specification.seconds) || specification.seconds < 1 || specification.seconds > 3600) {
      throw new Error('Set 1–100 dispatches and 1–3600 seconds');
    }
    if (specification.trial) this.journal.allowance(specification.trial, 6);
    const id = randomUUID();
    const workspace = join(this.store, 'workspaces', id);
    if (specification.source) {
      const source = realpathSync(specification.source);
      const location = relative(source, realpathSync(this.store));
      if (location === '' || location !== '..' && !location.startsWith('../') || !relative(this.store, source).startsWith('../')) throw new Error('Source directory contains Delphi state');
      candidateId(source);
      cpSync(source, workspace, { recursive: true, filter: path => basename(path) !== '.git' });
    } else privateDir(workspace);
    const candidate = candidateId(workspace);
    const checkpoint: ManagedCheckpoint = {
      state: { id, name: specification.name?.trim().slice(0, 90) || undefined, anchor: anchor.id, workspace, status: 'paused', turns: 0, candidate,
        evidence: [], verdicts: verdicts(anchor, [], candidate), reason: 'Ready to start.' },
      history: [], attempted: [], completed: [], step: 'decision',
      limits: { turns: specification.turns, deadline: 0, trial: specification.trial }
    };
    // Preserve the granted duration before execution starts.
    checkpoint.limits.deadline = -specification.seconds * 1000;
    this.journal.record('run.created', { anchor: anchor.id, turns: specification.turns, seconds: specification.seconds }, checkpoint);
    return id;
  }

  start(id: string) {
    if (this.active.has(id)) throw new Error('Run is already active');
    const checkpoint = this.get(id);
    if (['complete', 'stopped'].includes(checkpoint.state.status)) throw new Error('Run is closed');
    if (checkpoint.dispatch) this.reconcileRun(checkpoint);
    const candidate = candidateId(checkpoint.state.workspace);
    if (checkpoint.state.candidate !== candidate) throw new Error('Candidate changed outside Delphi since the checkpoint');
    const control = { signal: new AbortController() } as Control;
    this.active.set(id, control);
    const { limits } = checkpoint;
    if (limits.deadline <= 0) limits.deadline = Date.now() - limits.deadline;
    const agent = this.budgetedAgent(limits.trial);
    control.task = this.execute(checkpoint, control, agent)
      .catch(error => {
        checkpoint.state.status = control.desired ?? 'blocked';
        checkpoint.state.reason = String(error);
        this.journal.record('run.' + checkpoint.state.status, { reason: String(error) }, checkpoint);
      }).finally(() => this.active.delete(id));
  }

  private async execute(checkpoint: ManagedCheckpoint, control: Control, agent: Agent) {
    const { state, limits } = checkpoint;
    // The candidate directory is per run. Hold an OS lock for mutually exclusive execution
    // even when two Delphi entrypoints address the same journal.
    const lock = join(this.store, 'locks', digest(state.workspace) + '.lock');
    privateDir(join(this.store, 'locks'));
    const child = spawn('flock', ['-n', lock, '/bin/sh', '-c', 'printf locked; cat >/dev/null'], { stdio: ['pipe', 'pipe', 'ignore'] });
    child.stdin.on('error', () => {});
    const exited = new Promise<void>(resolve => child.once('close', () => resolve()));
    try {
      await new Promise<void>((resolve, reject) => {
        child.once('error', reject);
        child.once('exit', () => reject(new Error('Workspace is locked')));
        child.stdout.once('data', () => resolve());
      });
      await generate(agent, {
        store: this.store, workspace: state.workspace, anchorId: state.anchor, checkpoint,
        maxTurns: limits.turns, deadline: limits.deadline, signal: control.signal.signal,
        fastExamination: true, boundary: () => control.desired,
        journal: (type, data, value) => this.journal.record(type, data, value),
        examine: input => examineJob(input, agent, limits.deadline, control.signal.signal)
      });
    } finally { child.stdin.end(); await exited; }
  }

  recordReceipt(id: string, receipt: Receipt) {
    if (this.active.has(id)) throw new Error('Wait for the current operation to finish');
    const checkpoint = this.get(id);
    const state = checkpoint.state;
    const anchor = loadPackage(join(this.store, 'anchors'), state.anchor);
    const obligation = anchor.contract.obligations.find(item => item.id === receipt.obligation);
    if (['complete','stopped'].includes(state.status) || !state.snapshot ||
      receipt.anchor !== anchor.id || receipt.candidate !== state.candidate ||
      candidateId(state.snapshot) !== state.candidate || candidateId(state.workspace) !== state.candidate ||
      !obligation || ['local','browser','generated-browser'].includes(obligation.examiner) ||
      !['PASS','FAIL'].includes(receipt.verdict) || !receipt.examiner.trim() || !receipt.observation.trim() ||
      !receipt.bytes.length || receipt.bytes.length > 10_000_000) throw new Error('Receipt is outside the current examination authority');
    const { bytes, anchor: binding, ...observation } = receipt;
    const recordDigest = digest(bytes);
    const record = 'external-' + receipt.obligation + '-' + recordDigest + '.evidence';
    const path = join(this.store, 'runs', id, record);
    if (!existsSync(path)) writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
    if (digest(readFileSync(path)) !== recordDigest) throw new Error('External evidence integrity check failed');
    const evidence = { ...observation, record, recordDigest };
    state.evidence = [...state.evidence.filter(item => item.obligation !== obligation.id), evidence];
    state.verdicts = verdicts(anchor, state.evidence, state.candidate);
    if (evidence.verdict === 'FAIL') {
      checkpoint.history.push({ candidate: state.candidate, examination: [evidence] });
      checkpoint.rejected = state.candidate;
      checkpoint.step = 'decision';
      delete checkpoint.pending;
    }
    if (Object.values(state.verdicts).every(value => value === 'PASS')) {
      state.status = 'complete';
      state.reason = 'The current candidate passed examination against all three anchors.';
    }
    this.journal.record('examiner.receipt', { ...evidence, anchor: binding }, checkpoint);
    if (evidence.verdict === 'FAIL') {
      this.journal.record('candidate.rejected', { candidate: state.candidate, findings: [evidence] }, checkpoint);
    }
    if (state.status === 'complete') this.journal.record('run.complete', { verdicts: state.verdicts }, checkpoint);
  }

  submitForExamination(id: string) {
    if (this.active.has(id)) throw new Error('Pause the current run before submitting a candidate');
    const checkpoint = this.get(id);
    if (['complete', 'stopped'].includes(checkpoint.state.status)) throw new Error('Run is closed');
    if (checkpoint.dispatch?.write) throw new Error('Resolve the uncertain write before examination');
    const candidate = candidateId(checkpoint.state.workspace);
    if (candidate !== checkpoint.state.candidate || !Object.keys(tree(checkpoint.state.workspace, true)).length) {
      throw new Error('The workspace has no stable candidate to examine');
    }
    checkpoint.step = 'examine';
    delete checkpoint.dispatch;
    delete checkpoint.pending;
    this.journal.record('operator.examining', { candidate, reason: 'Operator submitted the stable candidate to the configured examiners.' }, checkpoint);
    this.start(id);
  }

  requestIndependentReview(id: string) {
    if (this.active.has(id)) throw new Error('Wait for the current operation to finish');
    const checkpoint = this.get(id);
    const { state, limits } = checkpoint;
    if (['complete','stopped'].includes(state.status)) throw new Error('Run is closed');
    const snapshot = state.snapshot;
    if (!snapshot || candidateId(snapshot) !== state.candidate) throw new Error('No stable examined candidate');
    const anchor = loadPackage(join(this.store, 'anchors'), state.anchor);
    const obligation = anchor.contract.obligations.find(item => item.examiner === 'codex' &&
      !state.evidence.some(evidence => evidence.obligation === item.id && evidence.candidate === state.candidate && evidence.record));
    if (!obligation) throw new Error('No independent reviewer remains unassigned for this candidate');
    const control = { signal: new AbortController() } as Control;
    const check = { anchor, obligation, candidate: state.candidate, snapshot, directory: join(this.store, 'runs', id) };
    checkpoint.review = { obligation: obligation.id, candidate: state.candidate };
    this.journal.record('examiner.started', { ...checkpoint.review, examiner: obligation.examiner }, checkpoint);
    this.active.set(id, control);
    control.task = examineJob(check, this.budgetedAgent(limits.trial), limits.deadline, control.signal.signal)
      .then(evidence => {
        if (!evidence) return;
        if (candidateId(snapshot) !== state.candidate) throw new Error('Candidate snapshot changed during independent review');
        delete checkpoint.review;
        state.evidence = state.evidence.filter(item => item.obligation !== obligation.id);
        state.evidence.push(evidence);
        state.verdicts = verdicts(anchor, state.evidence, state.candidate);
        if (evidence.verdict === 'FAIL') {
          checkpoint.history.push({ candidate: state.candidate, examination: [evidence] });
          checkpoint.step = 'decision';
          checkpoint.rejected = state.candidate;
          delete checkpoint.pending;
          this.journal.record('candidate.rejected', { candidate: state.candidate, findings: [evidence] }, checkpoint);
        }
        this.journal.record('examiner.observed', evidence, checkpoint);
      }).catch(error => {
        delete checkpoint.review;
        this.journal.record('examiner.interrupted', { obligation: obligation.id, error: String(error) }, checkpoint);
      }).finally(() => this.active.delete(id));
  }

  control(id: string, desired: 'paused' | 'stopped') {
    const active = this.active.get(id);
    if (active) {
      if (active.desired === 'stopped' || active.desired === desired) return;
      active.desired = desired;
      this.journal.record('operator.' + desired, { effective: desired === 'paused' ? 'next safe boundary' : 'cancel active work' }, this.get(id));
      if (desired === 'stopped') active.signal.abort();
      return;
    }
    const checkpoint = this.get(id);
    if (desired === 'stopped' && !['complete', 'stopped'].includes(checkpoint.state.status)) {
      checkpoint.state.status = 'stopped';
      checkpoint.state.reason = 'Operator stopped the run.';
      this.journal.record('run.stopped', { reason: checkpoint.state.reason }, checkpoint);
    }
  }

  get(id: string): ManagedCheckpoint {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Invalid run ID');
    const checkpoint = this.journal.get(id) as ManagedCheckpoint | undefined;
    if (!checkpoint) throw new Error('Run not found');
    return checkpoint;
  }

  isActive(id: string) { return this.active.has(id); }

  async wait(id: string) { await this.active.get(id)?.task; }
  async shutdown() {
    const pending = [...this.active.values()];
    for (const control of pending) { control.desired = 'paused'; control.signal.abort(); }
    await Promise.all(pending.map(control => control.task));
    this.journal.close();
  }

  artifact(id: string, name: string) {
    this.get(id);
    if (name.split('/').some(part => !part || ['.', '..'].includes(part)) || name.includes('\\')) throw new Error('Invalid artifact name');
    const run = join(this.store, 'runs', id);
    const path = join(run, name);
    if (!existsSync(path) || !lstatSync(path).isFile() || realpathSync(path) !== path) throw new Error('Artifact not found');
    return { path, bytes: readFileSync(path) };
  }

  artifacts(id: string) {
    this.get(id);
    const directory = join(this.store, 'runs', id);
    if (!existsSync(directory)) return [];
    return readdirSync(directory).flatMap(name => {
      const path = join(directory, name);
      if (lstatSync(path).isFile()) return [name];
      if (!name.startsWith('exam-')) return [];
      return readdirSync(path).filter(file => file.endsWith('.png') || file === 'steps.json').map(file => name + '/' + file);
    });
  }
}
