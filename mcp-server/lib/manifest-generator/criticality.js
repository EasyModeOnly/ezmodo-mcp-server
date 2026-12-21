/**
 * Criticality Classification for Context Manifest
 *
 * Determines which files are "critical" and qualify for LLM-enriched summaries.
 * A file is critical if it meets one or more signals:
 * - High inbound dependency count (many files depend on it)
 * - Tagged with 3+ domains (cross-cutting concern)
 * - Located in key directories (services/, handlers/, core/)
 * - Manually flagged via .context/critical-files.yaml
 */
import fs from 'fs';
import path from 'path';
// ============================================================================
// Key directory patterns
// ============================================================================
const DEFAULT_KEY_DIRECTORIES = [
  'services/',
  'handlers/',
  'core/',
  'middleware/',
  'contexts/',
  'internal/core/',
  'internal/api/handlers/',
  'internal/api/middleware/',
];
// ============================================================================
// Main classification function
// ============================================================================
/**
 * Classify all manifest entries by criticality.
 * Returns scored results for every entry, with isCritical = true for Tier 1.
 */
export function classifyEntries(manifest, options = {}) {
  const { dependencyThreshold = 5, domainThreshold = 3, keyDirectories = DEFAULT_KEY_DIRECTORIES, overridePath, projectRoot, } = options;
  // Build reverse dependency counts
  const inboundCounts = new Map();
  for (const entry of manifest.entries) {
    for (const dep of entry.dependencies) {
      inboundCounts.set(dep, (inboundCounts.get(dep) || 0) + 1);
    }
  }
  // Load manual overrides
  const manualCritical = loadManualOverrides(overridePath, projectRoot);
  // Build domain map per entry
  const domainCounts = countDomainsPerEntry(manifest);
  // Score each entry
  return manifest.entries.map((entry) => {
    const signals = [];
    let rawScore = 0;
    // Signal 1: High inbound dependency count
    const inbound = inboundCounts.get(entry.path) || 0;
    if (inbound >= dependencyThreshold) {
      signals.push(`high_dependency_count:${inbound}`);
      rawScore += Math.min(inbound / 20, 1); // Cap at 20 deps = max contribution
    }
    // Signal 2: Multi-domain (cross-cutting concern)
    const domainCount = domainCounts.get(entry.path) || 0;
    if (domainCount >= domainThreshold) {
      signals.push(`multi_domain:${domainCount}`);
      rawScore += 0.3;
    }
    // Signal 3: Key directory
    for (const dir of keyDirectories) {
      if (entry.path.includes(dir)) {
        signals.push(`key_directory:${dir.replace(/\/$/, '')}`);
        rawScore += 0.2;
        break; // Only count once
      }
    }
    // Signal 4: Manual override
    if (manualCritical.has(entry.path)) {
      signals.push('manual_override');
      rawScore += 0.5;
    }
    // Normalize score to 0-1
    const score = Math.min(rawScore, 1);
    const isCritical = signals.length > 0;
    return {
      path: entry.path,
      score,
      signals,
      isCritical,
    };
  });
}
/**
 * Get only the critical entries (Tier 1 files that qualify for LLM enrichment).
 */
export function getCriticalEntries(manifest, options = {}) {
  return classifyEntries(manifest, options)
    .filter((r) => r.isCritical)
    .sort((a, b) => b.score - a.score);
}
// ============================================================================
// Helpers
// ============================================================================
/**
 * Count how many distinct domains are associated with each file.
 * Looks at the file's own domain + domains of its direct dependencies.
 */
function countDomainsPerEntry(manifest) {
  const entryMap = new Map();
  for (const entry of manifest.entries) {
    entryMap.set(entry.path, entry);
  }
  const result = new Map();
  for (const entry of manifest.entries) {
    const domains = new Set();
    if (entry.domain)
      domains.add(entry.domain);
    // Count domains of direct dependencies
    for (const dep of entry.dependencies) {
      const depEntry = entryMap.get(dep);
      if (depEntry?.domain)
        domains.add(depEntry.domain);
    }
    result.set(entry.path, domains.size);
  }
  return result;
}
/**
 * Load manual override list from .context/critical-files.yaml.
 * Format: one file path per line (YAML list).
 */
function loadManualOverrides(overridePath, projectRoot) {
  const result = new Set();
  let filePath = overridePath ?? null;
  if (!filePath && projectRoot) {
    const candidate = path.join(projectRoot, '.ezmodo', 'manifest', 'critical-files.yaml');
    if (fs.existsSync(candidate))
      filePath = candidate;
  }
  if (!filePath)
    return result;
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    // Simple YAML list parser (- path/to/file)
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.startsWith('- ')) {
        result.add(trimmed.slice(2).trim());
      }
      else if (trimmed && !trimmed.startsWith('#')) {
        result.add(trimmed);
      }
    }
  }
  catch {
    // File doesn't exist or can't be read — that's fine
  }
  return result;
}
