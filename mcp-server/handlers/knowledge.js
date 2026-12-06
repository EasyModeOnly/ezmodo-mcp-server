/**
 * Knowledge export handlers (E:363 T:4207).
 *
 * export_knowledge takes a project's knowledge graph out of EzModo as an Open
 * Knowledge Format (OKF v0.2) bundle. In a checkout it writes the files to
 * `.ezmodo/knowledge/<projectSlug>/` and returns paths and counts, never the
 * contents. Over the remote connector there is nowhere to write them, so it
 * asks the API for counts only and returns the zip's download link: a whole
 * project does not belong in a chat.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { readConfig } from '../lib/local-cache.js';
import { knowledgeRoot, writeKnowledgeFiles } from '../lib/knowledge-files.js';
import { CONFIG } from '../config/index.js';

/** The checkout's project when none is named. */
async function resolveProjectId(projectId) {
  if (projectId) return projectId;
  const config = await readConfig();
  if (config?.projectId) return config.projectId;
  throw new Error('export_knowledge needs projectId (there is no .ezmodo/config.json here to default it from).');
}

function downloadUrl(downloadPath) {
  const base = String(CONFIG.webUrl || '').replace(/\/+$/, '');
  return base && downloadPath ? base + downloadPath : downloadPath;
}

/**
 * Export a project's knowledge as an OKF bundle.
 * @param {{projectId?: string, overwrite?: boolean}} args
 */
export async function exportKnowledge(args = {}) {
  const projectId = await resolveProjectId(args.projectId);
  const local = await knowledgeRoot();

  if (!local) {
    const summary = await callEzmodoAPI('mcpExportKnowledge', { projectId, summary: 'true' });
    return {
      projectId: summary?.projectId ?? projectId,
      okfVersion: summary?.okfVersion,
      counts: summary?.counts,
      truncated: summary?.truncated ?? [],
      downloadUrl: downloadUrl(summary?.downloadPath),
      message:
        'There is no local checkout here to write the bundle to. Download it as a zip from downloadUrl ' +
        '(signed in to EzModo in the browser): one markdown file per feature, decision, fact, document ' +
        'and "how it works" summary, with index.md and log.md.',
    };
  }

  const bundle = await callEzmodoAPI('mcpExportKnowledge', { projectId });
  const result = await writeKnowledgeFiles(
    { projectId: bundle?.projectId ?? projectId, projectSlug: bundle?.projectSlug, files: bundle?.files ?? [] },
    { overwrite: args.overwrite === true },
  );

  const response = {
    projectId: bundle?.projectId ?? projectId,
    okfVersion: bundle?.okfVersion,
    dir: result.dir,
    index: `${result.dir}/index.md`,
    counts: bundle?.counts,
    truncated: bundle?.truncated ?? [],
    written: result.written.length,
    unchanged: result.unchanged.length,
    removed: result.removed,
    localChanges: result.localChanges,
    downloadUrl: downloadUrl(bundle?.downloadPath),
  };
  response.message = result.localChanges.length > 0
    ? `Exported to ${result.dir}. ${result.localChanges.length} file(s) you edited since the last export were ` +
      'left as they are (localChanges); pass overwrite:true to replace them with EzModo\'s version.'
    : `Exported to ${result.dir}. Start at index.md; log.md lists what changed when.`;
  return response;
}
