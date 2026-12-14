// Minimal Chrome DevTools Protocol client for the scan-corpus scripts (dev only, never loaded by the app).
// Uses Node's built-in WebSocket and the installed Chrome/Edge, so no puppeteer/playwright dependency.
import { spawn, ChildProcess } from 'child_process';
import { existsSync } from 'fs';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

interface CdpMessage {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

export class Cdp {
  private nextId = 0;
  private readonly pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

  private constructor(
    private readonly ws: WebSocket,
    private readonly chrome: ChildProcess,
    private readonly profile: string,
  ) {
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as CdpMessage;
      const waiter = msg.id === undefined ? undefined : this.pending.get(msg.id);
      if (!waiter || msg.id === undefined) return;
      this.pending.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error.message));
      else waiter.resolve(msg.result);
    });
  }

  static async launch(): Promise<Cdp> {
    const exe = CANDIDATES.find((p): p is string => !!p && existsSync(p));
    if (!exe) throw new Error('Chrome/Edge not found; set CHROME_PATH');
    const profile = await mkdtemp(join(tmpdir(), 'scan-corpus-'));
    const chrome = spawn(exe, [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
      '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', 'about:blank',
    ]);
    const url = await new Promise<string>((resolve, reject) => {
      let buffered = '';
      chrome.stderr.on('data', (chunk: Buffer) => {
        buffered += chunk.toString();
        const m = buffered.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) resolve(m[1]);
      });
      chrome.on('exit', (code) => reject(new Error(`Chrome exited (${code})`)));
    });
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve(), { once: true });
      ws.addEventListener('error', () => reject(new Error('CDP connection failed')), { once: true });
    });
    return new Cdp(ws, chrome, profile);
  }

  send<T>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    const id = ++this.nextId;
    this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: (v) => resolve(v as T), reject });
    });
  }

  // A new tab; returns the session id used for page-level commands
  async newPage(): Promise<string> {
    const { targetId } = await this.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
    return sessionId;
  }

  // Evaluates an expression in the page and returns its JSON value (promises are awaited)
  async evaluate<T>(sessionId: string, expression: string): Promise<T> {
    const res = await this.send<{ result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      sessionId,
    );
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    }
    return res.result.value;
  }

  async close(): Promise<void> {
    this.ws.close();
    this.chrome.kill();
    await new Promise((r) => setTimeout(r, 300));
    await rm(this.profile, { recursive: true, force: true }).catch(() => undefined);
  }
}
