import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { Agent, AgentTurn } from '../src/agent.ts';
import { establish, loadPackage } from '../src/anchors.ts';
import { privateDir, atomic } from '../src/storage.ts';
import { candidateId, generate } from '../src/run.ts';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'oga-test-'));
  const workspace = join(root, 'candidate');
  const draft = join(root, 'draft');
  privateDir(workspace);
  privateDir(draft);
  atomic(join(draft, 'draft.json'), { inputs: { mockups: ['mockup-1.png'] }, brief: { unresolved: [] } });
  writeFileSync(join(draft, 'mockup-1.png'), readFileSync(new URL('../examples/shift-board/mockup.png', import.meta.url)));
  const references = join(root, 'references.json');
  atomic(references, {
    intendedResult: 'Display the approved title',
    obligations: [
      { id: 'V', anchor: 'visual', standard: 'Approved title', examination: 'Inspect title', examiner: 'local', check: 'title.mjs' },
      { id: 'F', anchor: 'functional', standard: 'Runnable page', examination: 'Use page', examiner: 'operator' },
      { id: 'A', anchor: 'adversarial', standard: 'Independent review', examination: 'Inspect real workflow', examiner: 'reviewer' }
    ]
  });
  writeFileSync(join(root, 'title.mjs'), "import {readFileSync} from 'node:fs'; const html=readFileSync('/candidate/index.html','utf8'); if(html !== 'Approved') {console.log('Wrong title'); process.exit(1)}");
  const anchorId = establish(join(root, 'anchors'), draft, references, true);
  return { root, workspace, draft, references, anchorId };
}
const decision = (disposition: string, units: unknown[] = []) => ({
  disposition, rationale: 'Based on the current observation', startingState: 'Reviewed workspace', units, verifiedUnits: []
});
const unit = (id: string) => ({
  id, outcome: 'Show title', anchors: ['V'], dependencies: [], preconditions: 'Workspace available',
  strategy: 'Write page', success: 'Approved title visible', failure: 'Wrong title', contingency: 'Correct title',
  containment: 'Keep old evidence', boundary: 'Only candidate', limit: 'One attempt'
});
function scripted(handler: (turn: AgentTurn) => unknown): Agent {
  return { async run(turn) { return { output: handler(turn), events: [], usage: [] }; } };
}
test('establishment requires approval and manifest catches changed assets', () => {
  const { root, anchorId, draft, references } = fixture();
  try {
    const store = join(root, 'anchors');
    assert.throws(() => establish(store, draft, references, false), /approve/);
    const pkg = loadPackage(store, anchorId);
    writeFileSync(pkg.images[0], 'tampered');
    assert.throws(() => loadPackage(store, anchorId), /integrity/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('protected examination drives a revised decision and retains unobserved gates', async () => {
  const { root, anchorId, workspace } = fixture();
  try {
    const page = join(workspace, 'index.html');
    writeFileSync(page, 'Wrong');
    let count = 0;
    const agent = scripted(turn => {
      count++;
      if (count === 1 || count === 4) return decision('examine');
      if (count === 2) {
        assert.match(turn.prompt, /Wrong title/);
        return decision('act', [unit('repair')]);
      }
      assert.equal(turn.write, true);
      writeFileSync(page, 'Approved');
      return { observed: 'Changed title', limitations: 'External reviewers pending' };
    });
    const { state } = await generate(agent, { store: root, anchorId, workspace, maxTurns: 4, deadline: Date.now() + 15_000 });
    assert.equal(state.status, 'partial');
    assert.deepEqual(state.verdicts, { visual: 'PASS', functional: 'UNPROVEN', adversarial: 'UNPROVEN' });
    assert.equal(state.candidate, candidateId(workspace));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('dispatch limit and aborted runs remain unsuccessful', async () => {
  const { root, anchorId, workspace } = fixture();
  try {
    let calls = 0;
    const agent = scripted(() => { calls++; return decision('act', [unit('work')]); });
    const options = { store: root, anchorId, workspace, maxTurns: 1, deadline: Date.now() + 15_000 };
    const limited = await generate(agent, options);
    assert.equal(limited.state.status, 'blocked');
    assert.equal(limited.state.turns, 1);
    const aborted = await generate(agent, { ...options, signal: AbortSignal.abort() });
    assert.equal(aborted.state.status, 'blocked');
    assert.equal(calls, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('external observations apply only to the exact examined candidate', async () => {
  const { root, anchorId, workspace } = fixture();
  try {
    writeFileSync(join(workspace, 'index.html'), 'Approved');
    const candidate = candidateId(workspace);
    const options = { store: root, anchorId, workspace, maxTurns: 1, deadline: Date.now() + 15_000 };
    const { state: prior } = await generate(scripted(() => decision('examine')), options);
    assert.equal(prior.status, 'partial');
    const receipts = ['F', 'A'].map(obligation => ({
      obligation, candidate, verdict: 'PASS' as const, examiner: 'Independent observer',
      observation: 'Observed workflow', bytes: Buffer.from('Observed evidence')
    }));
    const agent = scripted(() => { throw new Error('No dispatch required'); });
    const { state: complete, directory } = await generate(agent, { ...options, prior, receipts });
    assert.equal(complete.status, 'complete');
    assert.equal(complete.turns, 0);
    assert.equal(readFileSync(join(directory, complete.evidence.find(item => item.obligation === 'A')!.record!), 'utf8'), 'Observed evidence');
    writeFileSync(join(workspace, 'additional.txt'), 'Candidate has changed');
    const { state: changed } = await generate(agent, { ...options, prior, receipts });
    assert.equal(changed.status, 'partial');
    assert.equal(changed.verdicts.adversarial, 'UNPROVEN');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
