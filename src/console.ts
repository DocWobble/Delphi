import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { Agent } from './agent.ts';
import { processResult } from './agent.ts';
import { draft, establish, loadPackage } from './anchors.ts';
import { Controller } from './controller.ts';
import { candidateId } from './run.ts';
import { atomic, digest, entries, object, privateDir, readJson, required, tree } from './storage.ts';

const web = new URL('../web/', import.meta.url);
const capBytes = 15_000_000;
const uuid = /^[0-9a-f-]{36}$/;
const hash = /^[a-f0-9]{64}$/;

async function payload(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > capBytes) throw new Error('Request exceeds 15 MB');
    chunks.push(part);
  }
  return object(JSON.parse(Buffer.concat(chunks).toString()));
}

function reply(response: ServerResponse, body: unknown, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function decode(value: unknown) {
  const encoded = required(value, 'base64 evidence');
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)) throw new Error('Invalid base64 evidence');
  return Buffer.from(encoded, 'base64');
}

export async function exportRun(controller: Controller, id: string) {
  const checkpoint = controller.get(id);
  const state = checkpoint.state;
  if (controller.isActive(id) || state.status === 'running') throw new Error('Pause or close the run before exporting');
  const anchor = loadPackage(join(controller.store, 'anchors'), state.anchor);
  const temporary = mkdtempSync(join(tmpdir(), 'delphi-export-'));
  try {
    const stage = join(temporary, 'Delphi-run');
    privateDir(stage);
    cpSync(anchor.directory, join(stage, 'anchor'), { recursive: true });
    if (state.snapshot) {
      if (candidateId(state.snapshot) !== state.candidate) throw new Error('Examined snapshot no longer matches the closeout');
      cpSync(state.snapshot, join(stage, 'candidate'), { recursive: true });
    }
    const evidence = join(stage, 'records');
    privateDir(evidence);
    for (const name of controller.artifacts(id)) {
      const source = controller.artifact(id, name);
      const target = join(evidence, name);
      privateDir(join(target, '..'));
      writeFileSync(target, source.bytes);
    }
    const events = [];
    let after = 0;
    while (true) {
      const batch = controller.journal.events(id, after);
      if (!batch.length) break;
      events.push(...batch);
      after = batch.at(-1)!.sequence;
    }
    atomic(join(stage, 'checkpoint.json'), checkpoint);
    atomic(join(stage, 'events.json'), events);
    const files = Object.keys(tree(stage));
    atomic(join(stage, 'checksums.json'), Object.fromEntries(files.map(name => [name, digest(readFileSync(join(stage, name)))])));
    const destination = join(temporary, 'run.zip');
    const result = await processResult('zip', ['-q', '-r', destination, 'Delphi-run'], { cwd: temporary, deadline: Date.now() + 30000 });
    if (result.code !== 0) throw new Error('ZIP export failed: ' + result.stderr);
    return readFileSync(destination);
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}

export async function serve(store: string, requestedPort = 0, agent?: Agent) {
  const controller = new Controller(store, agent);
  const token = randomUUID();
  const drafts = join(store, 'drafts');
  privateDir(drafts);
  const jobs = new Map<string, 'running' | string>();
  const streams = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    void handle(request, response).catch(error => {
      if (!response.headersSent) reply(response, { error: String(error instanceof Error ? error.message : error) }, 400);
      else response.end();
    });
  });
  let authority = '';
  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (request.headers.host !== authority) { reply(response, { error: 'Invalid host' }, 403); return; }
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const url = new URL(request.url ?? '/', 'http://' + authority);
    const [, api, version, resource, id, action] = url.pathname.split('/');
    if (request.method === 'GET' && ['/', '/app.js', '/style.css'].includes(url.pathname)) {
      const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = readFileSync(new URL(name, web), 'utf8').replace('DELPHI_SESSION_TOKEN', token);
      response.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
      response.end(file);
      return;
    }
    if (api !== 'api' || version !== 'v1') { reply(response, { error: 'Not found' }, 404); return; }
    if (request.method === 'POST' && (request.headers.origin !== 'http://' + authority ||
      request.headers['x-delphi-token'] !== token || request.headers['content-type'] !== 'application/json')) {
      reply(response, { error: 'Operator session required' }, 403);
      return;
    }
    if (resource === 'anchors') {
      if (request.method === 'GET' && !id) {
        const root = join(store, 'anchors');
        reply(response, existsSync(root) ? readdirSync(root).filter(name => hash.test(name)).map(name => {
          try { const item = loadPackage(root, name); return { id: name, title: item.contract.intendedResult }; }
          catch { return { id: name, title: 'Integrity check failed' }; }
        }) : []);
        return;
      }
      if (request.method === 'GET' && id && hash.test(id)) {
        const anchor = loadPackage(join(store, 'anchors'), id);
        const asset = url.searchParams.get('asset');
        if (asset !== null) {
          const path = anchor.images.find(file => basename(file) === asset);
          if (!path) throw new Error('Visual reference not found');
          response.setHeader('Content-Type', path.endsWith('.png') ? 'image/png' : 'image/jpeg');
          response.end(readFileSync(path));
        } else reply(response, { id, contract: anchor.contract, draft: anchor.draft, images: anchor.images.map(path => basename(path)) });
        return;
      }
    }
    if (resource === 'drafts') {
      if (request.method === 'POST' && !id) {
        const body = await payload(request);
        const draftId = randomUUID();
        const destination = join(drafts, draftId);
        const intent = required(body.intent, 'intent');
        const stress = required(body.stress, 'stress profile');
        const trial = typeof body.trial === 'string' && body.trial.trim() ? body.trial.trim() : undefined;
        const images = entries(body.images, 'mockups').map(decode);
        if (!images.length || images.length > 12) throw new Error('Supply 1–12 mockups');
        privateDir(destination);
        atomic(join(destination, 'metadata.json'), { trial });
        const scratch = mkdtempSync(join(tmpdir(), 'delphi-draft-'));
        const files = images.map((bytes, index) => {
          const path = join(scratch, index + '.image');
          writeFileSync(path, bytes, { mode: 0o600 });
          return path;
        });
        jobs.set(draftId, 'running');
        void draft(controller.budgetedAgent(trial), scratch, intent, stress, files, destination)
          .then(() => jobs.delete(draftId)).catch(error => {
            atomic(join(destination, 'error.json'), { error: String(error) });
            jobs.delete(draftId);
          }).finally(() => rmSync(scratch, { recursive: true, force: true }));
        reply(response, { id: draftId }, 202);
        return;
      }
      if (id && uuid.test(id)) {
        const root = join(drafts, id);
        if (request.method === 'GET') {
          const asset = url.searchParams.get('asset');
          if (asset !== null) {
            if (!/^mockup-[0-9]+\.(png|jpg)$/.test(asset)) throw new Error('Invalid mockup name');
            response.setHeader('Content-Type', asset.endsWith('.png') ? 'image/png' : 'image/jpeg');
            response.end(readFileSync(join(root, asset)));
            return;
          }
          if (existsSync(join(root, 'draft.json'))) reply(response, { draft: readJson(join(root, 'draft.json')), metadata: readJson(join(root, 'metadata.json')) });
          else if (existsSync(join(root, 'error.json'))) reply(response, readJson(join(root, 'error.json')));
          else reply(response, { status: jobs.get(id) ?? 'interrupted' });
          return;
        }
        if (request.method === 'POST' && action === 'establish') {
          const body = await payload(request);
          const references = object(body.references);
          for (const value of entries(body.checks ?? [], 'checks')) {
            const check = object(value);
            const name = required(check.name, 'examiner filename');
            if (!/^[A-Za-z0-9_-]+\.mjs$/.test(name)) throw new Error('Invalid examiner filename');
            writeFileSync(join(root, name), decode(check.bytes), { mode: 0o600 });
          }
          atomic(join(root, 'references.json'), references);
          const anchor = establish(join(store, 'anchors'), root, join(root, 'references.json'), body.approve === true);
          reply(response, { anchor });
          return;
        }
      }
    }
    if (resource === 'runs') {
      if (request.method === 'GET' && !id) {
        const legacy = join(store, 'runs');
        const runs = controller.journal.list().map(value => value.state);
        const known = new Set(runs.map(run => run.id));
        const previous = existsSync(legacy) ? readdirSync(legacy).filter(name => uuid.test(name) && !known.has(name))
          .flatMap(name => {
            const file = join(legacy, name, 'state.json');
            return existsSync(file) ? [{ ...object(readJson(file)), legacy: true }] : [];
          }) : [];
        reply(response, [...runs, ...previous]);
        return;
      }
      if (request.method === 'POST' && !id) {
        const body = await payload(request);
        reply(response, { id: controller.create({
          anchor: required(body.anchor, 'anchor'), name: typeof body.name === 'string' ? body.name : undefined, source: typeof body.source === 'string' && body.source.trim() ? body.source.trim() : undefined,
          seconds: Number(body.seconds), turns: Number(body.turns),
          trial: typeof body.trial === 'string' && body.trial.trim() ? body.trial.trim() : undefined
        }) }, 201);
        return;
      }
      if (!id || !uuid.test(id)) throw new Error('Invalid run ID');
      if (request.method === 'GET' && !action) {
        const managed = controller.journal.get(id);
        if (!managed) {
          reply(response, { state: readJson(join(store, 'runs', id, 'state.json')), legacy: true });
          return;
        }
        const checkpoint = controller.get(id);
        reply(response, { ...checkpoint, active: controller.isActive(id), artifacts: controller.artifacts(id),
          allowance: checkpoint.limits.trial ? controller.journal.allowance(checkpoint.limits.trial, 6) : null });
        return;
      }
      controller.get(id);
      if (request.method === 'GET' && action === 'events') {
        let sequence = Number(request.headers['last-event-id'] ?? url.searchParams.get('after') ?? 0);
        if (!Number.isSafeInteger(sequence) || sequence < 0) throw new Error('Invalid event cursor');
        response.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
        response.write(': connected\n\n');
        streams.add(response);
        const send = () => {
          for (const event of controller.journal.events(id, sequence)) {
            sequence = event.sequence;
            if (!response.write('id: ' + sequence + '\ndata: ' + JSON.stringify(event) + '\n\n')) {
              response.end();
              break;
            }
          }
        };
        send();
        const timer = setInterval(send, 350);
        response.on('close', () => { clearInterval(timer); streams.delete(response); });
        return;
      }
      if (request.method === 'POST') {
        const body = await payload(request);
        if (action === 'pause' || action === 'stop') controller.control(id, action === 'pause' ? 'paused' : 'stopped');
        else if (action === 'start') controller.start(id);
        else if (action === 'examine') controller.submitForExamination(id);
        else if (action === 'review') controller.requestIndependentReview(id);
        else if (action === 'receipt') {
          if (body.confirm !== true) throw new Error('Confirm observed evidence provenance');
          controller.recordReceipt(id, {
            anchor: required(body.anchor, 'anchor'), candidate: required(body.candidate, 'candidate'),
            obligation: required(body.obligation, 'obligation'), examiner: required(body.examiner, 'examiner'),
            observation: required(body.observation, 'observation'), verdict: body.verdict as 'PASS' | 'FAIL',
            bytes: decode(body.bytes)
          });
        } else { reply(response, { error: 'Unknown action' }, 404); return; }
        reply(response, { accepted: true }, 202);
        return;
      }
      if (request.method === 'GET' && action === 'artifact') {
        const file = controller.artifact(id, required(url.searchParams.get('name'), 'artifact'));
        if (file.path.endsWith('.png') && file.bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
          response.setHeader('Content-Type', 'image/png');
        } else {
          response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        }
        response.end(file.bytes);
        return;
      }
      if (request.method === 'GET' && action === 'export') {
        const bytes = await exportRun(controller, id);
        response.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="Delphi-run-' + id + '.zip"' });
        response.end(bytes);
        return;
      }
    }
    reply(response, { error: 'Not found' }, 404);
  }
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Console failed to bind');
  authority = '127.0.0.1:' + address.port;
  controller.reconcile();
  return {
    url: 'http://' + authority, controller,
    async close() {
      for (const stream of streams) stream.end();
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeIdleConnections(); });
      await controller.shutdown();
    }
  };
}
