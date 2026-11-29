/**
 * A minimal Language Server Protocol client over a child process's stdio
 * (E-356, T:4162).
 *
 * Hand-rolled rather than vscode-jsonrpc: the spike (T:4160) drove gopls,
 * typescript-language-server and the Dart analysis server with this much and
 * no more, the package ships to every user through npx so a dependency costs
 * all of them, and one server request has to be answered in a way a generic
 * client would not: `workspace/applyEdit` is always refused. Code operations
 * apply edits themselves, after the checks in DEC:258; a server that could
 * write files on its own would bypass every one of them.
 *
 * Readiness is the subtle part. Every server answers before it has loaded the
 * project, with partial results and no error (tsserver returned 1 reference
 * of 2473 when asked too early). `waitForReady` waits until the server's
 * work-done progress has ended, which all three servers report.
 */

// A namespace import, read at call time: tests that mock child_process with
// only the functions they need must still be able to load this module.
import * as childProcess from 'node:child_process';

const STDERR_TAIL = 4096;

export class LspConnection {
  /**
   * @param {import('node:child_process').ChildProcess} child
   * @param {object} [options]
   * @param {(method: string, params: any) => any} [options.onServerRequest]
   *   Answers server-to-client requests other than the ones handled here.
   * @param {() => number} [options.now]
   */
  constructor(child, { onServerRequest, now = () => Date.now() } = {}) {
    this.child = child;
    this.onServerRequest = onServerRequest;
    this.now = now;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = Buffer.alloc(0);
    this.stderrTail = '';
    this.activeProgress = new Set();
    this.progressBegins = 0;
    this.exited = false;
    this.exitCode = null;
    this.listeners = new Set();

    child.stdout.on('data', (chunk) => this.onData(chunk));
    child.stderr?.on('data', (chunk) => {
      this.stderrTail = (this.stderrTail + chunk.toString()).slice(-STDERR_TAIL);
    });
    child.on('exit', (code, signal) => {
      this.exited = true;
      this.exitCode = code ?? signal;
      const error = new Error(`language server exited (${this.exitCode})${this.stderrSuffix()}`);
      for (const { reject } of this.pending.values()) reject(error);
      this.pending.clear();
      this.emit();
    });
    child.on('error', (error) => {
      this.exited = true;
      for (const { reject } of this.pending.values()) reject(error);
      this.pending.clear();
      this.emit();
    });
    // A server that dies mid-write must not crash the MCP server with EPIPE.
    child.stdin.on('error', () => {});
  }

  /** Spawn a server and wrap it. */
  static spawn(command, args, { cwd, env, onServerRequest } = {}) {
    const child = childProcess.spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return new LspConnection(child, { onServerRequest });
  }

  get pid() {
    return this.child.pid;
  }

  stderrSuffix() {
    const tail = this.stderrTail.trim().split('\n').slice(-5).join('\n');
    return tail ? `: ${tail}` : '';
  }

  send(message) {
    if (this.exited) throw new Error(`language server is not running${this.stderrSuffix()}`);
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...message }), 'utf8');
    this.child.stdin.write(`Content-Length: ${body.length}\r\n\r\n`);
    this.child.stdin.write(body);
  }

  request(method, params, { timeoutMs = 120000 } = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        try {
          this.send({ method: '$/cancelRequest', params: { id } });
        } catch {
          // the server is gone; the timeout is the answer
        }
        reject(new Error(`${method} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      try {
        this.send({ id, method, params });
      } catch (error) {
        this.pending.get(id)?.reject(error);
        this.pending.delete(id);
      }
    });
  }

  notify(method, params) {
    this.send({ method, params });
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      const separator = this.buffer.indexOf('\r\n\r\n');
      if (separator < 0) return;
      const header = this.buffer.subarray(0, separator).toString('ascii');
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        // Not a frame we understand: drop the header and resynchronise.
        this.buffer = this.buffer.subarray(separator + 4);
        continue;
      }
      const length = Number(match[1]);
      const start = separator + 4;
      if (this.buffer.length < start + length) return;
      const raw = this.buffer.subarray(start, start + length).toString('utf8');
      this.buffer = this.buffer.subarray(start + length);
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        continue;
      }
      this.dispatch(message);
    }
  }

  dispatch(message) {
    if (message.id !== undefined && message.method === undefined) {
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      this.pending.delete(message.id);
      if (message.error) {
        const error = new Error(`${message.error.message} (LSP ${message.error.code})`);
        error.lspCode = message.error.code;
        waiter.reject(error);
      } else {
        waiter.resolve(message.result ?? null);
      }
      return;
    }
    if (message.id !== undefined) {
      this.answerServerRequest(message);
      return;
    }
    this.onNotification(message.method, message.params);
  }

  answerServerRequest({ id, method, params }) {
    let result = null;
    let error;
    switch (method) {
    case 'workspace/applyEdit':
      // Never. See the module comment.
      result = { applied: false, failureReason: 'ezmodo code operations apply edits themselves' };
      break;
    case 'workspace/configuration':
      result = (params?.items || []).map(() => null);
      break;
    default:
      if (this.onServerRequest) {
        try {
          result = this.onServerRequest(method, params) ?? null;
        } catch (e) {
          error = { code: -32603, message: e.message };
        }
      }
    }
    try {
      this.send(error ? { id, error } : { id, result });
    } catch {
      // server gone
    }
  }

  onNotification(method, params) {
    if (method === '$/progress') {
      const kind = params?.value?.kind;
      const token = String(params?.token);
      if (kind === 'begin') {
        this.activeProgress.add(token);
        this.progressBegins++;
      } else if (kind === 'end') {
        this.activeProgress.delete(token);
      }
      this.emit();
    } else if (method === '$/analyzerStatus') {
      // Dart's own status. An isAnalyzing:false arrives before the real run,
      // so it is treated as progress (begin on true, end on false) rather
      // than as "ready" on its own.
      if (params?.isAnalyzing) {
        if (!this.activeProgress.has('$/analyzerStatus')) this.progressBegins++;
        this.activeProgress.add('$/analyzerStatus');
      } else {
        this.activeProgress.delete('$/analyzerStatus');
      }
      this.emit();
    }
  }

  emit() {
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Resolve once the server has finished the work it started.
   *
   * Done when no progress is active and either some began since the call
   * (the load we were waiting for has ended) or none began within `graceMs`
   * (there was nothing to load). `maxMs` bounds the wait; the result says
   * whether it was reached so a caller can report the answer as possibly
   * partial instead of passing it off as complete.
   *
   * @returns {Promise<{ms: number, complete: boolean}>}
   */
  waitForReady({ graceMs = 3000, maxMs = 120000 } = {}) {
    const startedAt = this.now();
    const beginsAtStart = this.progressBegins;
    return new Promise((resolve) => {
      let timer;
      const finish = (complete) => {
        this.listeners.delete(check);
        clearTimeout(timer);
        resolve({ ms: this.now() - startedAt, complete });
      };
      const check = () => {
        if (this.exited) return finish(false);
        const elapsed = this.now() - startedAt;
        if (this.activeProgress.size > 0) {
          if (elapsed >= maxMs) return finish(false);
          return schedule(maxMs - elapsed);
        }
        if (elapsed >= maxMs) return finish(this.progressBegins > beginsAtStart);
        if (this.progressBegins > beginsAtStart) return finish(true);
        if (elapsed >= graceMs) return finish(true);
        return schedule(Math.min(graceMs, maxMs) - elapsed);
      };
      const schedule = (ms) => {
        clearTimeout(timer);
        timer = setTimeout(check, Math.max(ms, 1));
        timer.unref?.();
      };
      this.listeners.add(check);
      check();
    });
  }

  /** Ask politely, then insist. */
  async shutdown({ timeoutMs = 3000 } = {}) {
    if (this.exited) return;
    try {
      await this.request('shutdown', null, { timeoutMs });
      this.notify('exit', null);
    } catch {
      // fall through to kill
    }
    if (!this.exited) {
      const timer = setTimeout(() => this.kill(), timeoutMs);
      timer.unref?.();
    }
  }

  kill() {
    if (this.exited) return;
    try {
      this.child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
}
