import { spawn } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CodexAgent, ExecutableAgent } from './agent.ts';
import { draft, establish, loadPackage } from './anchors.ts';
import { candidateId, generate } from './run.ts';
import type { Evidence, RunState } from './run.ts';
import { atomic, digest, entries, object, privateDir, readJson, required } from './storage.ts';

const store = join(homedir(), '.local', 'state', 'anchor-generate-harness');
const args = parseArgs({ allowPositionals: true, options: {
  intent: { type: 'string' }, stress: { type: 'string' }, mockup: { type: 'string', multiple: true },
  out: { type: 'string' }, draft: { type: 'string' }, references: { type: 'string' },
  approve: { type: 'boolean' }, anchor: { type: 'string' }, workspace: { type: 'string' },
  agent: { type: 'string', default: 'codex' }, turns: { type: 'string', default: '12' },
  seconds: { type: 'string', default: '900' }, run: { type: 'string' }, receipts: { type: 'string' },
  locked: { type: 'boolean' }, port: { type: 'string', default: '4317' }, body: { type: 'string' }
}});
const [command, subcommand] = args.positionals;
const flags = args.values;
const flag = (value: unknown, label: string) => required(value, '--' + label);
function boundedInt(value: string, min: number, max: number) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw new Error('Limit outside supported range');
  return number;
}

function under(parent: string, path: string) {
  const difference = relative(parent, path);
  return !isAbsolute(difference) && difference !== '..' && !difference.startsWith('../');
}

function localText(path: string) {
  const info = lstatSync(path);
  if (!info.isFile() || info.size > 150_000) throw new Error('Expected a regular input file of at most 150 KB');
  return readFileSync(path, 'utf8');
}

async function main() {
  if (!command || command === 'help') {
    console.log([
      'anchor draft --intent FILE --stress FILE --mockup FILE [--mockup FILE] --out DIR',
      'anchor establish --draft DIR --references FILE --approve',
      'generate --anchor ID --workspace DIR [--agent codex|/absolute/adapter] [--turns 12] [--seconds 900]',
      'resume --run ID --receipts FILE --approve [--turns 12] [--seconds 900]',
      'status --run ID',
      'console [--port 4317]',
      'run list|create|show|start|pause|stop|examine|review|receipt|export [--run ID] [--body FILE] [--out FILE]'
    ].join('\n'));
    return;
  }
  if (command === 'run') {
    const { consoleCommand } = await import('./console-client.ts');
    await consoleCommand(flag(subcommand, 'run subcommand'), {
      port: boundedInt(flags.port, 1, 65535), run: flags.run, body: flags.body, out: flags.out
    });
    return;
  }
  if (command === 'console' && flags.locked) {
    const { serve } = await import('./console.ts');
    const app = await serve(store, boundedInt(flags.port, 0, 65535));
    console.log(app.url);
    let closing = false;
    const close = () => {
      if (closing) return;
      closing = true;
      void app.close().catch(error => { console.error(String(error)); process.exitCode = 1; });
    };
    process.once('SIGINT', close).once('SIGTERM', close);
    return;
  }
  if (command === 'console') {
    privateDir(store);
    const child = spawn('flock', ['--no-fork', '--nonblock', join(store, 'console.lock'),
      process.execPath, ...process.execArgv, ...process.argv.slice(1), '--locked'], { stdio: 'inherit' });
    process.once('SIGINT', () => child.kill('SIGINT'));
    process.once('SIGTERM', () => child.kill('SIGTERM'));
    process.exitCode = await new Promise<number>(resolve => child.once('exit', code => resolve(code ?? 1)));
    return;
  }
  if (flags.agent !== 'codex' && !isAbsolute(flags.agent)) throw new Error('Use codex or an absolute path to a trusted adapter executable');
  const agent = flags.agent === 'codex' ? new CodexAgent() : new ExecutableAgent(flags.agent);
  if (command === 'anchor' && subcommand === 'draft') {
    const destination = resolve(flag(flags.out, 'out'));
    privateDir(destination);
    const workspace = mkdtempSync(join(tmpdir(), 'oga-draft-'));
    try {
      await draft(agent, workspace,
        localText(flag(flags.intent, 'intent')), localText(flag(flags.stress, 'stress')),
        (flags.mockup ?? []).map(file => resolve(file)), destination);
    } finally { rmSync(workspace, { recursive: true, force: true }); }
    console.log(join(destination, 'draft.json'));
    return;
  }
  if (command === 'anchor' && subcommand === 'establish') {
    console.log(establish(join(store, 'anchors'), flag(flags.draft, 'draft'), flag(flags.references, 'references'), flags.approve === true));
    return;
  }
  if (!['generate', 'resume', 'status'].includes(command)) throw new Error('Unknown command');
  let prior: RunState | undefined;
  let priorPath: string | undefined;
  if (command !== 'generate') {
    const id = flag(flags.run, 'run');
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid run ID');
    priorPath = join(store, 'runs', id, 'state.json');
    prior = readJson(priorPath) as RunState;
  }
  const workspace = realpathSync(prior?.workspace ?? flag(flags.workspace, 'workspace'));
  if (!lstatSync(workspace).isDirectory() || under(workspace, store) || under(store, workspace)) {
    throw new Error('Use a dedicated project directory outside the harness state directory');
  }
  const lock = join(store, 'locks', digest(workspace) + '.lock');
  privateDir(join(store, 'locks'));
  if (!flags.locked) {
    const child = spawn('flock', ['--no-fork', '--nonblock', '--conflict-exit-code', '73',
      lock, process.execPath, ...process.execArgv, ...process.argv.slice(1), '--locked'], { stdio: 'inherit' });
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    const interrupt = () => forward('SIGINT');
    const terminate = () => forward('SIGTERM');
    process.on('SIGINT', interrupt).on('SIGTERM', terminate);
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject).once('exit', resolve);
    });
    process.off('SIGINT', interrupt).off('SIGTERM', terminate);
    if (code === 73) throw new Error('Workspace is already in use');
    process.exitCode = code ?? 1;
    return;
  }
  if (prior?.status === 'running' && priorPath) {
    prior.status = 'blocked';
    prior.reason = 'The previous controller stopped before closeout.';
    prior.verdicts = { visual: 'UNPROVEN', functional: 'UNPROVEN', adversarial: 'UNPROVEN' };
    atomic(priorPath, prior);
  }
  if (command === 'status') {
    console.log(JSON.stringify(prior, null, 2));
    return;
  }
  const anchorId = prior?.anchor ?? flag(flags.anchor, 'anchor');
  const anchor = loadPackage(join(store, 'anchors'), anchorId);
  const receipts: (Evidence & { bytes: Buffer })[] = [];
  if (command === 'resume') {
    if (!flags.approve) throw new Error('Confirm the external observer records with --approve');
    const current = candidateId(workspace);
    if (prior?.candidate !== current) throw new Error('Workspace changed since the previous closeout');
    for (const raw of entries(readJson(flag(flags.receipts, 'receipts')), 'receipts')) {
      const item = object(raw);
      const obligation = anchor.contract.obligations.find(obligation => obligation.id === item.obligation);
      if (!obligation || obligation.examiner === 'local' || item.candidate !== current || item.anchor !== anchor.id ||
        !['PASS', 'FAIL'].includes(String(item.verdict)) || receipts.some(record => record.obligation === obligation.id)) {
        throw new Error('Receipt must identify a unique external obligation and match the current candidate and anchor');
      }
      const examiner = required(item.examiner, 'observer identity');
      const record = resolve(required(item.record, 'observer evidence file'));
      const info = lstatSync(record);
      if (!info.isFile() || !info.size || info.size > 10_000_000 || under(workspace, realpathSync(record))) {
        throw new Error('Supply a nonempty evidence file outside the writable candidate (at most 10 MB)');
      }
      receipts.push({ obligation: obligation.id, candidate: current, examiner, record, bytes: readFileSync(record),
        verdict: item.verdict as 'PASS' | 'FAIL', observation: required(item.observation, 'observer finding') });
    }
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on('SIGINT', stop).on('SIGTERM', stop);
  try {
    const result = await generate(agent, {
      store, workspace, anchorId, prior, receipts, signal: controller.signal,
      maxTurns: boundedInt(flags.turns, 1, 100),
      deadline: Date.now() + boundedInt(flags.seconds, 1, 3600) * 1000,
      used: (phase, count) => console.error('Turn ' + count + ' · ' + phase)
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.state.status !== 'complete') process.exitCode = 2;
  } finally { process.off('SIGINT', stop).off('SIGTERM', stop); }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
