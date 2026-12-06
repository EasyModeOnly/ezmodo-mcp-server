#!/usr/bin/env node
// Launches @ezmodo/mcp-server the way a client does and checks it over stdio
// (E-282 #3133).
//
//   node scripts/ci/mcp-stdio-smoke.mjs --spec ./ezmodo-mcp-server-0.23.0.tgz --junit smoke.xml
//   node scripts/ci/mcp-stdio-smoke.mjs --spec @ezmodo/mcp-server@latest --junit smoke.xml
//
// Why: nothing used to start the server as a client does. #2653 (npx could not
// pick a bin, so every plugin install died with CONNECTION_CLOSED) shipped
// because the unit tests import the handlers directly and never go through npx.
// This runs the plugin's exact launch line (plugins/ezmodo/.mcp.json), plus the
// short `npx -y <spec>` form, from a clean HOME, npm cache and working
// directory, and speaks MCP to it over stdio:
//
//   initialize → tools/list → (long form only) authenticate status, and one API
//   tool with no credential, which must answer with a sign-in URL and leave the
//   process running.
//
// It is a raw JSON-RPC client on purpose, with no dependencies: it reads the
// wire, so a bug in the MCP SDK the server is built on cannot be masked by the
// same SDK on the client side, and it runs before anything is installed.
//
// No network beyond the npm registry: EZMODO_API_URL points at a closed local
// port and no credential is present, so no call can reach EzModo.
//
// Exits non-zero when any check fails. --junit writes a JUnit report either
// way, for scripts/ci/upload-test-results.mjs.

import { spawn } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { clientVersionLabel, tagClient, toJUnit } from "./junit.mjs"

export { toJUnit }

/** The plugin's launch line, minus the package spec (plugins/ezmodo/.mcp.json). */
export const BIN = "ezmodo-mcp-server"

/** Protocol version a current client opens with. */
export const PROTOCOL_VERSION = "2025-06-18"

/**
 * Tools that must be listed. Not the whole surface (113 tools in 0.23): a few
 * from different handler modules, so a tarball missing a directory fails here
 * rather than on the first call that needs it.
 */
export const CORE_TOOLS = [
  "authenticate",
  "get_current_project_context",
  "get_task",
  "manage_task",
  "get_epic",
  "search_features",
  "list_test_suites",
]

/** Fewer tools than this means part of the surface did not load. */
export const MIN_TOOLS = 100

/** A cold npx install downloads the server's dependencies; allow for it. */
const START_TIMEOUT_MS = 180_000
const CALL_TIMEOUT_MS = 30_000

/**
 * The two launch forms, as argv after `npx`.
 *
 * long  — what the plugin runs. `-p` names the package, the last word the bin.
 * short — `npx -y <pkg>`: npx picks the bin named after the package
 *         (`mcp-server`). Absent before #2653, and the form most READMEs show.
 */
export function launchForms(spec) {
  return [
    { name: "long", args: ["-y", "-p", spec, BIN] },
    { name: "short", args: ["-y", spec] },
  ]
}

/**
 * The command a client spawns for `npx <args>`.
 *
 * On Windows npx is `npx.cmd`, and Node refuses to spawn a .cmd without a
 * shell (CVE-2024-27980), so clients run it through `cmd /c` — the form Claude
 * Code's docs give for Windows. Doing the same here is the point: it is the
 * path a Windows user's client takes.
 */
export function npxCommand(args, platform = process.platform) {
  if (platform === "win32") return { command: "cmd.exe", args: ["/d", "/s", "/c", "npx", ...args] }
  return { command: "npx", args }
}

/**
 * An environment with no ezmodo credential and nothing of the runner's user:
 * HOME, APPDATA and the npm cache all point into `root`, so neither a stored
 * key nor a cached copy of the package can make the run pass.
 */
export function isolatedEnv(base, root) {
  const env = {}
  for (const [k, v] of Object.entries(base)) {
    if (/^EZMODO_/i.test(k)) continue
    env[k] = v
  }
  Object.assign(env, {
    HOME: root,
    USERPROFILE: root,
    APPDATA: join(root, "AppData", "Roaming"),
    LOCALAPPDATA: join(root, "AppData", "Local"),
    XDG_CONFIG_HOME: join(root, ".config"),
    npm_config_cache: join(root, "npm-cache"),
    npm_config_update_notifier: "false",
    // Port 9 (discard) is closed on every runner: a call that tried to reach
    // EzModo would fail fast instead of touching a real environment.
    EZMODO_API_URL: "http://127.0.0.1:9",
    // The sign-in prompt opens a browser; xdg-open honours this on Linux.
    // Elsewhere a browser may open on the runner, which is harmless.
    BROWSER: "none",
  })
  return env
}

/**
 * Splits newline-delimited stdout into JSON-RPC messages. Anything on stdout
 * that is not one is a protocol break — a stray console.log is enough to make
 * a client drop the connection — so it is returned for the caller to report.
 */
export function parseFrames(buffer) {
  const lines = buffer.split("\n")
  const rest = lines.pop() ?? ""
  const messages = []
  const garbage = []
  for (const line of lines) {
    const text = line.replace(/\r$/, "")
    if (!text.trim()) continue
    try {
      const msg = JSON.parse(text)
      if (msg && msg.jsonrpc === "2.0") messages.push(msg)
      else garbage.push(text)
    } catch {
      garbage.push(text)
    }
  }
  return { messages, garbage, rest }
}

/** A stdio JSON-RPC session with one spawned server. */
export class Session {
  constructor({ command, args, env, cwd }) {
    this.child = spawn(command, args, { env, cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    this.pending = new Map()
    this.nextId = 1
    this.stdoutRest = ""
    this.garbage = []
    this.stderr = ""
    this.exited = null
    this.child.stdout.setEncoding("utf8")
    this.child.stdout.on("data", (chunk) => {
      const { messages, garbage, rest } = parseFrames(this.stdoutRest + chunk)
      this.stdoutRest = rest
      this.garbage.push(...garbage)
      for (const msg of messages) {
        const waiter = msg.id !== undefined ? this.pending.get(msg.id) : undefined
        if (!waiter) continue
        this.pending.delete(msg.id)
        waiter.resolve(msg)
      }
    })
    this.child.stderr.setEncoding("utf8")
    this.child.stderr.on("data", (chunk) => {
      // Kept for the failure message; the tail is what explains a crash.
      this.stderr = (this.stderr + chunk).slice(-8000)
    })
    this.child.on("exit", (code, signal) => {
      this.exited = { code, signal }
      for (const waiter of this.pending.values()) {
        waiter.reject(new Error(`server exited (code ${code}, signal ${signal}) before answering`))
      }
      this.pending.clear()
    })
    this.child.on("error", (err) => {
      for (const waiter of this.pending.values()) waiter.reject(err)
      this.pending.clear()
    })
  }

  request(method, params, timeoutMs = CALL_TIMEOUT_MS) {
    if (this.exited) return Promise.reject(new Error(`server already exited (code ${this.exited.code})`))
    const id = this.nextId++
    const msg = { jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`${method}: no answer within ${timeoutMs / 1000}s`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (m) => {
          clearTimeout(timer)
          if (m.error) reject(new Error(`${method}: ${m.error.code} ${m.error.message}`))
          else resolvePromise(m.result)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })
      this.child.stdin.write(JSON.stringify(msg) + "\n")
    })
  }

  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }) + "\n")
  }

  /** Closing stdin is how a client ends a stdio session. */
  async close() {
    if (this.exited) return
    this.child.stdin.end()
    const done = new Promise((r) => this.child.once("exit", r))
    const timeout = new Promise((r) => setTimeout(r, 5000, "timeout"))
    if ((await Promise.race([done, timeout])) === "timeout") {
      // On Windows the child is cmd.exe; kill the tree, not just the shell.
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(this.child.pid), "/t", "/f"])
      else this.child.kill("SIGKILL")
    }
  }
}

/** The text of a tools/call result, parsed when it is JSON. */
export function resultPayload(result) {
  const text = (result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n")
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

async function check(results, name, fn) {
  const started = Date.now()
  try {
    await fn()
    results.push({ name, status: "pass", durationMs: Date.now() - started })
    console.log(`  ✓ ${name}`)
  } catch (err) {
    results.push({ name, status: "fail", durationMs: Date.now() - started, message: err.message })
    console.log(`  ✗ ${name}\n      ${err.message.split("\n").join("\n      ")}`)
  }
}

function assert(cond, message) {
  if (!cond) throw new Error(message)
}

/** Runs every check for one launch form. Never throws. */
export async function runForm(form, spec, results) {
  const root = mkdtempSync(join(tmpdir(), `mcp-smoke-${form.name}-`))
  const { command, args } = npxCommand(form.args)
  console.log(`\n[${form.name}] npx ${form.args.join(" ")}`)
  const session = new Session({ command, args, env: isolatedEnv(process.env, root), cwd: root })
  const withStderr = (err) => {
    const tail = session.stderr.trim().split("\n").slice(-15).join("\n")
    return new Error(tail ? `${err.message}\n--- server stderr (tail) ---\n${tail}` : err.message)
  }

  const from = results.length
  let serverVersion = "unknown"
  let initialized = false
  await check(results, `${form.name}: initialize`, async () => {
    let init
    try {
      init = await session.request(
        "initialize",
        { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "ezmodo-stdio-smoke", version: "1" } },
        START_TIMEOUT_MS,
      )
    } catch (err) {
      throw withStderr(err)
    }
    assert(init?.serverInfo?.name === "ezmodo-mcp-server", `unexpected serverInfo: ${JSON.stringify(init?.serverInfo)}`)
    assert(init?.capabilities?.tools, "server did not advertise the tools capability")
    if (init.serverInfo.version) serverVersion = String(init.serverInfo.version)
    session.notify("notifications/initialized")
    initialized = true
  })

  if (initialized) {
    await check(results, `${form.name}: tools/list`, async () => {
      const { tools } = await session.request("tools/list", {})
      const names = new Set((tools ?? []).map((t) => t.name))
      const missing = CORE_TOOLS.filter((t) => !names.has(t))
      assert(missing.length === 0, `missing tools: ${missing.join(", ")}`)
      assert(names.size >= MIN_TOOLS, `only ${names.size} tools listed, expected at least ${MIN_TOOLS}`)
    })
  }

  // The no-credential path is the first thing a new user meets; run it once,
  // on the form the plugin uses.
  if (initialized && form.name === "long") {
    await check(results, `${form.name}: authenticate status with no credential`, async () => {
      const payload = resultPayload(await session.request("tools/call", { name: "authenticate", arguments: { action: "status" } }))
      const text = JSON.stringify(payload)
      assert(/"authenticated":\s*false|not signed in/i.test(text), `expected signed-out status, got: ${text.slice(0, 400)}`)
    })

    await check(results, `${form.name}: API tool with no credential returns a sign-in URL`, async () => {
      const result = await session.request("tools/call", { name: "get_task", arguments: { taskId: "stdio-smoke" } })
      assert(!result?.isError, `sign-in guidance must not be an error result: ${JSON.stringify(result).slice(0, 400)}`)
      const payload = resultPayload(result)
      assert(payload?.authenticated === false, `expected authenticated:false, got: ${JSON.stringify(payload).slice(0, 400)}`)
      assert(typeof payload?.authUrl === "string" && /^https?:\/\//.test(payload.authUrl), `expected an authUrl, got: ${JSON.stringify(payload).slice(0, 400)}`)
    })

    await check(results, `${form.name}: server still running after the sign-in prompt`, async () => {
      await session.request("ping", {})
      assert(!session.exited, "server exited")
    })
  }

  await check(results, `${form.name}: stdout carries only JSON-RPC`, async () => {
    assert(session.garbage.length === 0, `non-protocol output on stdout:\n${session.garbage.slice(0, 5).join("\n")}`)
  })

  // The support matrix's Version column reads this (#3688): the server is
  // what this row tests, on this OS and Node.
  tagClient(results, from, clientVersionLabel("ezmodo-mcp-server", serverVersion, { extra: [`Node ${process.versions.node.split(".")[0]}`] }))

  await session.close()
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  } catch {
    // Windows can hold a handle on the npm cache briefly; a leftover temp dir
    // is not a failure.
  }
}

/**
 * A tarball as a package spec npx accepts in both forms. It must be absolute,
 * because npx runs from the temp working directory, and it needs `file:`: in
 * the short form npx treats a bare path as a command to execute, not a package.
 */
export function toSpec(input) {
  if (!/\.tgz$/.test(input)) return input
  return `file:${resolve(input).replace(/\\/g, "/")}`
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) args[argv[i].slice(2)] = argv[i + 1]
  }
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.spec) {
    console.error("usage: mcp-stdio-smoke.mjs --spec <tarball|package@version> [--junit <file>] [--forms long,short]")
    process.exit(2)
  }
  const spec = toSpec(args.spec)
  const wanted = new Set((args.forms ?? "long,short").split(","))
  const results = []
  for (const form of launchForms(spec).filter((f) => wanted.has(f.name))) {
    await runForm(form, spec, results)
  }

  const classname = `mcp-stdio.${process.platform}.node${process.versions.node.split(".")[0]}`
  if (args.junit) writeFileSync(args.junit, toJUnit("MCP server stdio smoke", classname, results))

  const failed = results.filter((r) => r.status === "fail")
  console.log(`\n${results.length - failed.length}/${results.length} checks passed (${classname})`)
  process.exit(failed.length ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
