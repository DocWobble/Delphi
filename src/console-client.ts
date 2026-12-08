import { readFileSync, writeFileSync } from 'node:fs';

export async function consoleCommand(action: string, options: {
  port: number; run?: string; body?: string; out?: string
}) {
  const origin = 'http://127.0.0.1:' + options.port;
  const base = origin + '/api/v1/runs';
  const run = options.run;
  const id = run && /^[0-9a-f-]{36}$/.test(run) ? run : undefined;
  if (!['list', 'create', 'show', 'start', 'pause', 'stop', 'examine', 'review', 'receipt', 'export'].includes(action)) {
    throw new Error('Unknown managed run command');
  }
  if (!['list','create'].includes(action) && !id) throw new Error('Specify --run ID');
  const write = ['create','start','pause','stop','examine','review','receipt'].includes(action);
  const path = !id ? base : base + '/' + id + (action === 'show' ? '' : '/' + action);
  let response: Response;
  if (write) {
    const html = await (await fetch(origin)).text();
    const token = html.match(/name="delphi-token" content="([^"]+)"/)?.[1];
    if (!token) throw new Error('Console operator session unavailable');
    const payload = options.body ? readFileSync(options.body, 'utf8') : '{}';
    response = await fetch(path, {
      method: 'POST', headers: { Origin: origin, 'X-Delphi-Token': token, 'Content-Type': 'application/json' },
      body: payload
    });
  } else response = await fetch(path);
  if (!response.ok) throw new Error((await response.json()).error);
  if (action === 'export') {
    if (!options.out) throw new Error('Specify --out FILE');
    writeFileSync(options.out, Buffer.from(await response.arrayBuffer()), { flag: 'wx', mode: 0o600 });
    console.log(options.out);
  } else console.log(JSON.stringify(await response.json(), null, 2));
}
