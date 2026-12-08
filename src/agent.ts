import { spawn } from 'node:child_process';
import { accessSync, constants, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';

export interface AgentTurn {
  phase: string;
  prompt: string;
  images: string[];
  workspace: string;
  write: boolean;
  schema: object;
  deadline: number;
  signal?: AbortSignal;
  onEvent?: (event: unknown) => void;
}
export interface AgentResult {
  output: unknown;
  events: unknown[];
  usage: unknown[];
}
export interface Agent {
  run(turn: AgentTurn): Promise<AgentResult>;
}

export function processResult(executable: string, args: string[], options: {
  cwd: string; input?: string; deadline: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv; onLine?: (line: string) => void;
}): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    if (Date.now() >= options.deadline || options.signal?.aborted) {
      reject(new Error('Execution cancelled or deadline reached'));
      return;
    }
    const child = spawn(executable, args, { cwd: options.cwd, env: options.env, detached: true, stdio: 'pipe' });
    let stdout = '';
    let stderr = '';
    let tail = '';
    let failure: Error | undefined;
    const stop = (error: Error) => {
      failure ??= error;
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); }
        catch (cause) { if ((cause as NodeJS.ErrnoException).code !== 'ESRCH') throw cause; }
      }
    };
    const cancel = () => stop(new Error('Interrupted'));
    const timer = setTimeout(() => stop(new Error('Execution deadline reached')), options.deadline - Date.now());
    options.signal?.addEventListener('abort', cancel, { once: true });
    child.stdout.setEncoding('utf8').on('data', chunk => {
      stdout += chunk;
      if (stdout.length > 8_000_000) { stop(new Error('Output exceeded 8 MB')); return; }
      if (options.onLine) {
        const lines = (tail + chunk).split('\n');
        tail = lines.pop() ?? '';
        try { for (const line of lines) options.onLine(line); }
        catch (error) { stop(new Error('Cannot retain runner events: ' + String(error))); }
      }
    });
    child.stderr.setEncoding('utf8').on('data', chunk => {
      stderr += chunk;
      if (stderr.length > 1_000_000) stop(new Error('Diagnostics exceeded 1 MB'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(options.input);
    child.on('error', error => { failure ??= error; });
    child.on('close', code => {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
      if (failure) reject(failure);
      else resolve({ stdout, stderr, code });
    });
  });
}

function resolveCodex() {
  for (const directory of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    const executable = resolve(directory, 'codex');
    try {
      accessSync(executable, constants.X_OK);
      return realpathSync(executable);
    } catch (error) {
      if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
  }
  throw new Error('Codex CLI was not found on PATH');
}

export function codexPermissionArgs(executable: string, write: boolean) {
  const rules = [
    '":minimal"="read"', '":workspace_roots"="' + (write ? 'write' : 'read') + '"',
    JSON.stringify(executable) + '="read"'
  ];
  return [
    '-c', 'default_permissions="oga"', '-c', 'permissions.oga.filesystem={' + rules.join(',') + '}',
    '-c', 'permissions.oga.network.enabled=false', '-c', 'web_search="disabled"'
  ];
}

export class CodexAgent implements Agent {
  async run(turn: AgentTurn): Promise<AgentResult> {
    const scratch = mkdtempSync(join(tmpdir(), 'oga-codex-'));
    try {
      const schema = join(scratch, 'schema.json');
      writeFileSync(schema, JSON.stringify(turn.schema));
      const env: NodeJS.ProcessEnv = {};
      for (const name of ['HOME', 'PATH', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TERM', 'CODEX_HOME', 'XDG_RUNTIME_DIR']) {
        if (process.env[name] !== undefined) env[name] = process.env[name];
      }
      const executable = resolveCodex();
      const result = await processResult(executable, [
        ...codexPermissionArgs(executable, turn.write),
        '--ask-for-approval', 'never', 'exec', '--ephemeral', '--json',
        '--ignore-user-config', '--ignore-rules', '--disable', 'hooks', '--disable', 'apps', '--skip-git-repo-check',
        '-c', 'mcp_servers={}',
        '--cd', turn.workspace, '--output-schema', schema,
        ...turn.images.flatMap(image => ['--image', image]), '-'
      ], { cwd: turn.workspace, input: turn.prompt, deadline: turn.deadline, signal: turn.signal, env,
        onLine: turn.onEvent && (line => {
          if (line.trim()) turn.onEvent?.(JSON.parse(line));
        })
      });
      if (result.code !== 0) throw new Error('Codex failed: ' + result.stderr.slice(-3000));
      const events = result.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      const messages = events.filter(event => event.type === 'item.completed' && event.item?.type === 'agent_message');
      if (events.some(event => event.type === 'turn.failed') || !messages.length) throw new Error('Codex returned no successful structured response');
      return {
        output: JSON.parse(messages.at(-1).item.text),
        events,
        usage: events.filter(event => event.type === 'turn.completed').map(event => event.usage)
      };
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  }
}

/** An operator-installed adapter receives one turn as JSON on stdin. */
export class ExecutableAgent implements Agent {
  private executable: string;

  constructor(executable: string) { this.executable = executable; }

  async run(turn: AgentTurn): Promise<AgentResult> {
    const result = await processResult(this.executable, [], {
      cwd: turn.workspace,
      deadline: turn.deadline,
      signal: turn.signal,
      input: JSON.stringify({ ...turn, signal: undefined })
    });
    if (result.code !== 0) throw new Error('External adapter failed: ' + result.stderr.slice(-3000));
    const response = JSON.parse(result.stdout) as AgentResult;
    if (!response || !Object.hasOwn(response, 'output') || !Array.isArray(response.events) || !Array.isArray(response.usage)) {
      throw new Error('External adapter must return output, events, and usage');
    }
    return response;
  }
}
