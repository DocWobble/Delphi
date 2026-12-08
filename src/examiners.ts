import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { processResult } from './agent.ts';
import type { Agent } from './agent.ts';
import { schema, stringSchema } from './anchors.ts';
import { browserSteps, probeSchema } from './generated.ts';
import type { BrowserStep } from './generated.ts';
import { atomic, digest, object, required } from './storage.ts';
import type { Evidence, Examination } from './run.ts';

const runtime = fileURLToPath(new URL('../node_modules', import.meta.url));

export async function examineJob(input: Examination, agent: Agent, deadline: number, signal: AbortSignal): Promise<Evidence | undefined> {
  const { anchor, obligation, candidate, snapshot, directory } = input;
  const prefix = 'exam-' + obligation.id + '-' + candidate;
  const record = prefix + '.json';
  const base = { obligation: obligation.id, examiner: obligation.examiner, candidate, record };
  if (obligation.examiner === 'codex') {
    try {
      const visit = anchor.oga?.adversarial.find(item => item.id === obligation.id);
      const existing = visit && anchor.oga?.functional.filter(journey => visit.mayVary.includes(journey.id));
      const result = await agent.run({
        phase: 'independent-examination', workspace: snapshot, write: false, images: anchor.images, deadline, signal,
        schema: schema({ observation: stringSchema, reproduction: stringSchema, limitation: stringSchema,
          ...(visit ? { basedOn: stringSchema, probe: probeSchema } : {}) }),
        prompt: 'Independently examine this candidate. You are an external visitor, not the builder. Choose a fresh variation and investigate beyond rehearsed cases within the allowed authority. Report only observed facts as observations, and label suspicions. Do not modify artifacts or issue an acceptance verdict. ' +
          (visit ? 'Propose an executable browser probe when useful (or []). A probe grounded in an approved variable journey uses basedOn=the journey ID and reproduces every step verbatim except for substituting fresh fill inputs; all selectors and expected observations stay fixed. Other probes use basedOn="". Report the material rejection the probe could expose.\n' : '\n') +
          JSON.stringify({ examination: obligation, visit, variableJourneys: existing, candidate })
      });
      atomic(join(directory, record), result);
      const output = object(result.output);
      const message = [required(output.observation, 'observation'), required(output.reproduction, 'reproduction'),
        required(output.limitation, 'limitation')].join('\n');
      if (visit) {
        const probe = browserSteps(output.probe);
        if (probe.some(step => ['text','value','visible','absent'].includes(step.action))) {
          const journey = existing?.find(item => item.id === output.basedOn);
          const permitted = journey && journey.steps.length === probe.length &&
            probe.some((step, index) => step.action === 'fill' && step.value !== journey.steps[index].value) &&
            probe.every((step, index) => {
              const approved = journey.steps[index];
              return step.action === approved.action && step.selector === approved.selector &&
                (step.action === 'fill' || step.value === approved.value);
            });
          const observation = await browserJob(input, deadline, signal, probe);
          if (permitted && observation.verdict === 'FAIL') return {
            ...observation, observation: message + '\nProtected fresh-input probe reproduced an approved rejection condition.\n' + observation.observation
          };
          return { ...base, verdict: 'UNPROVEN', observation: message +
            '\nProtected probe: ' + observation.observation + '\nFurther adjudication is required for this visit.',
            recordDigest: digest(readFileSync(join(directory, record))) };
        }
      }
      return { ...base, verdict: 'UNPROVEN', observation: message + '\nOperator adjudication is required for this independent observation.',
        recordDigest: digest(readFileSync(join(directory, record))) };
    } catch (error) {
      atomic(join(directory, record), { error: String(error) });
      return { ...base, verdict: 'UNPROVEN', observation: String(error) };
    }
  }
  if (obligation.examiner !== 'generated-browser' && (obligation.examiner !== 'browser' || !obligation.check)) return undefined;
  return browserJob(input, deadline, signal);
}

async function browserJob(input: Examination, deadline: number, signal: AbortSignal, probe?: BrowserStep[]): Promise<Evidence> {
  const { anchor, obligation, candidate, snapshot, directory } = input;
  const prefix = 'exam-' + obligation.id + '-' + candidate + (probe ? '-probe' : input.interim ? '-interim' : '');
  const record = prefix + '.json';
  const base = { obligation: obligation.id, examiner: obligation.examiner, candidate, record };
  const generated = obligation.examiner === 'generated-browser' || probe !== undefined;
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
    ...(generated ? ['/node', '/anchor/browser-journey.mjs', obligation.id,
      ...(probe ? [JSON.stringify({ steps: probe })] : [])]
      : ['/node', '/anchor/checks/' + obligation.check, '/candidate', '/anchor', '/evidence'])];
  try {
    const result = await processResult('bwrap', args, { cwd: snapshot, signal, deadline: Math.min(Date.now() + 45000, deadline) });
    const details = JSON.stringify({ ...result, executable: 'bwrap', arguments: args, candidate, anchor: anchor.id, runnerHash: generated ? digest(readFileSync(join(anchor.directory, 'browser-journey.mjs'))) : undefined });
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
