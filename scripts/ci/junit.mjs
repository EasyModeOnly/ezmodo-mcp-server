// JUnit XML for the repo's CI scripts (mcp-stdio-smoke, api-smoke).
// scripts/ci/upload-test-results.mjs sends the file as it is, and EzModo
// matches each <testcase> to a case by externalKey = "<classname>.<name>",
// so classnames and names must stay stable across runs.

/**
 * @typedef {{ name: string, status: "pass"|"fail"|"skip", durationMs: number, message?: string, classname?: string, properties?: Record<string, string> }} Result
 */

/**
 * The property a harness sets to the client it tested (#3688). EzModo's JUnit
 * import writes it as the run notes' first line, "Client: <value>", the same
 * line a manual Install & connect run starts with (DEC:249), and
 * scripts/ci/support-matrix.mjs reads it back for the help page's table.
 */
export const CLIENT_VERSION_PROPERTY = "client.version"

/** The OS name the support matrix shows for a Node platform. */
export function osName(platform = process.platform) {
  return { darwin: "macOS", win32: "Windows", linux: "Linux" }[platform] ?? platform
}

/**
 * A client.version value: "<client> <version> · <OS>", plus any extra
 * segments (" · Node 22"). The client name must not end in a version-like
 * word, because the reader takes the last word as the version.
 */
export function clientVersionLabel(client, version, { platform = process.platform, extra = [] } = {}) {
  return [`${client} ${version}`.trim(), osName(platform), ...extra].join(" · ")
}

/**
 * The version number in a `--version` line ("codex-cli 0.167.2",
 * "2.1.283 (Claude Code)"), or the trimmed line when it has none.
 */
export function versionNumber(output) {
  const line = String(output ?? "").trim().split("\n").pop()?.trim() ?? ""
  return line.match(/\d+(?:\.\d+)+(?:[-+][\w.]+)?/)?.[0] ?? (line || "unknown")
}

/** Sets client.version on each result from index `from` on, in place. */
export function tagClient(results, from, label) {
  for (const r of results.slice(from)) r.properties = { ...r.properties, [CLIENT_VERSION_PROPERTY]: label }
  return results
}

function propertiesXml(props, indent) {
  const entries = Object.entries(props ?? {}).filter(([, v]) => v !== undefined && v !== "")
  if (!entries.length) return []
  return [
    `${indent}<properties>`,
    ...entries.map(([k, v]) => `${indent}  <property name="${xmlEscape(k)}" value="${xmlEscape(v)}"/>`),
    `${indent}</properties>`,
  ]
}

export function xmlEscape(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // XML 1.0 has no representation for most control characters.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
}

/**
 * A JUnit report: one <testsuite> holding one <testcase> per result, all under
 * `classname`. Callers put whatever distinguishes their runs (OS and Node for
 * the stdio smoke) in the classname, so each becomes its own case. A result
 * with its own `classname` keeps it (bun-junit.mjs, one per test file).
 * `properties` go on the <testsuite>; a result's own `properties` go on its
 * <testcase> and win over the suite's on import.
 * `wallMs` is how long the whole run took; it becomes the suite time, which
 * EzModo reads as the run's duration (E:371 T:4525). A harness that runs
 * cases concurrently must pass it: without it the suite time is the cases
 * added up, which overstates a parallel run.
 */
export function toJUnit(suiteName, classname, results, { properties, wallMs } = {}) {
  const failures = results.filter((r) => r.status === "fail").length
  const skipped = results.filter((r) => r.status === "skip").length
  const time = (Number.isFinite(wallMs) && wallMs > 0 ? wallMs : results.reduce((t, r) => t + r.durationMs, 0)) / 1000
  const cases = results.map((r) => {
    const open = `    <testcase classname="${xmlEscape(r.classname ?? classname)}" name="${xmlEscape(r.name)}" time="${(r.durationMs / 1000).toFixed(3)}"`
    const props = propertiesXml(r.properties, "      ")
    if (r.status === "pass" && !props.length) return `${open}/>`
    const inner = [...props]
    if (r.status === "skip") inner.push(`      <skipped message="${xmlEscape(r.message ?? "")}"/>`)
    if (r.status === "fail") inner.push(`      <failure message="${xmlEscape(r.message.split("\n")[0])}">${xmlEscape(r.message)}</failure>`)
    return [`${open}>`, ...inner, `    </testcase>`].join("\n")
  })
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<testsuites tests="${results.length}" failures="${failures}" time="${time.toFixed(3)}">`,
    `  <testsuite name="${xmlEscape(suiteName)}" tests="${results.length}" failures="${failures}" skipped="${skipped}" time="${time.toFixed(3)}">`,
    ...propertiesXml(properties, "    "),
    ...cases,
    `  </testsuite>`,
    `</testsuites>`,
    ``,
  ].join("\n")
}
