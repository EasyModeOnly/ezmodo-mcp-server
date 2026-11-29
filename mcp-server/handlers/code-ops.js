/**
 * Handlers for the code operation tools (E-356, DEC:258). Thin: each one
 * calls the shared CodeOps service and turns its typed errors into messages
 * an agent can act on.
 */

import { CodeOps } from '../lib/code-ops/service.js';
import { CodeWrites } from '../lib/code-ops/writes.js';
import { manageTask } from './tasks.js';

let service = null;

/** One service per process, so language servers stay warm for the session. */
function getService() {
  if (!service) {
    const ops = new CodeOps();
    const writes = new CodeWrites({ ops, updateTask: manageTask });
    service = {
      findReferences: (a) => ops.findReferences(a),
      goToDefinition: (a) => ops.goToDefinition(a),
      renameSymbol: (a) => writes.renameSymbol(a),
      moveFile: (a) => writes.moveFile(a),
      organizeImports: (a) => writes.organizeImports(a),
    };
  }
  return service;
}

/** Test seam. */
export function setCodeOpsServiceForTests(replacement) {
  service = replacement;
}

/**
 * Run an operation, rewording the two refusals that have a fix: a missing
 * server or prerequisite, and a call from outside a local checkout.
 */
async function run(fn) {
  try {
    return await fn(getService());
  } catch (error) {
    if (error.code === 'not_available') {
      throw new Error(`not_available: ${error.message}.${error.fix ? ` Fix: ${error.fix}` : ''}`);
    }
    if (error.code === 'refused' || error.code === 'stale') {
      throw new Error(`refused: ${error.message}`);
    }
    if (error.code === 'local_only') {
      throw new Error(`local_only: ${error.message}`);
    }
    throw error;
  }
}

export const findReferences = (args) => run((s) => s.findReferences(args || {}));
export const goToDefinition = (args) => run((s) => s.goToDefinition(args || {}));
export const renameSymbol = (args) => run((s) => s.renameSymbol(args || {}));
export const moveFile = (args) => run((s) => s.moveFile(args || {}));
export const organizeImports = (args) => run((s) => s.organizeImports(args || {}));
