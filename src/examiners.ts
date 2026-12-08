import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { processResult } from './agent.ts';
import type { Agent } from './agent.ts';
import { schema, stringSchema } from './anchors.ts';
import { atomic, digest, object, required } from './storage.ts';
import type { Evidence, Examination } from './run.ts';

const runtime = fileURLToPath(new URL('../node_modules', import.meta.url));

export async function examineJob(input: Examination, agent: Agent, deadline: number, signal: AbortSignal): Promise<Evidence | undefined> {
  const { anchor, obligation, candidate, snapshot, directory } = input;
  const prefix = 'exam-' + obligation.id + '-' + candidate;
  const record = prefix + '.json';
  const base = { obligation: obligation.id, examiner: obligation.examiner, candidate, record };
  if (obligation.examiner === 'codex') {
    // The independent reviewer identifies observations. The operator validates the finding or
    // reruns the proposed probe before supplying a verdict.
    try {
      const result = await agent.run({
        phase: 'independent-examination', workspace: snapshot, write: false, images: anchor.images, deadline, signal,
        schema: schema({ observation: stringSchema, reproduction: stringSchema, limitation: stringSchema }),
        prompt: 'Independently inspect this frozen candidate using read-only tools. Investigate beyond rehearsed cases within exam authority. Report observations, reproduction, and limitations. Do not modify anything or issue a verdict.\n' +
          JSON.stringify({ contract: anchor.contract, examination: obligation, candidate })
      });
      atomic(join(directory, record), result);
      const output = object(result.output);
      return { ...base, verdict: 'UNPROVEN', observation: [required(output.observation, 'observation'),
        required(output.reproduction, 'reproduction'), required(output.limitation, 'limitation')].join('\n') +
        '\nOperator adjudication is required for this independent observation.' };
    } catch (error) {
      atomic(join(directory, record), { error: String(error) });
      return { ...base, verdict: 'UNPROVEN', observation: String(error) };
    }
  }
  if (obligation.examiner !== 'browser' || !obligation.check) return undefined;
  const output = join(directory, prefix);
  mkdirSync(output, { mode: 0o700, recursive: true });
  const args = ['--unshare-all', '--die-with-parent', '--new-session', '--clearenv',
    '--ro-bind', '/usr', '/usr', '--ro-bind', '/lib', '/lib', '--ro-bind-try', '/lib64', '/lib64',
    '--ro-bind', '/bin', '/bin', '--ro-bind-try', '/etc/fonts', '/etc/fonts',
    '--ro-bind-try', '/opt/google/chrome', '/opt/google/chrome', '--proc', '/proc', '--dev', '/dev',
    '--tmpfs', '/tmp', '--setenv', 'HOME', '/tmp', '--setenv', 'PATH', '/usr/bin:/bin',
    '--ro-bind', process.execPath, '/node', '--ro-bind', runtime, '/node_modules',
    '--ro-bind', snapshot, '/candidate', '--ro-bind', anchor.directory, '/anchor',
    '--bind', output, '/evidence', '--chdir', '/candidate',
    '/node', '/anchor/checks/' + obligation.check, '/candidate', '/anchor', '/evidence'];
  try {
    const result = await processResult('bwrap', args, { cwd: snapshot, signal, deadline: Math.min(Date.now() + 45000, deadline) });
    const details = JSON.stringify({ ...result, executable: 'bwrap', arguments: args, candidate, anchor: anchor.id });
    writeFileSync(join(directory, record), details, { mode: 0o600 });
    return {
      ...base, recordDigest: digest(details),
      verdict: result.code === 0 ? 'PASS' : result.code === 1 && !result.stderr.startsWith('bwrap:') ? 'FAIL' : 'UNPROVEN',
      observation: (result.stdout + '\n' + result.stderr).trim().slice(0, 6000) || 'Browser exited with ' + result.code
    };
  } catch (error) {
    atomic(join(directory, record), { error: String(error) });
    return { ...base, verdict: 'UNPROVEN', observation: String(error) };
  }
}
