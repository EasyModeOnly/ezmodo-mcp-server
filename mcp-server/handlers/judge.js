/**
 * `decide` (E:350 T:4147): typed questions for the judge. A thin pass-through:
 * the API renders the state, votes, and downgrades any answer whose threshold
 * has not been measured to unsure / not_measured.
 */

import { callEzmodoAPI } from '../lib/http-client.js';
import { localProjectFor } from '../lib/local-project.js';

export async function decide({ state, questions, projectId } = {}) {
  if (state === undefined || state === null || state === '') {
    throw new Error('Pass the state to judge (a string or an object such as {title, description}).');
  }
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error('Pass at least one question, e.g. [{key:"task_type"}].');
  }
  if (questions.length > 5) {
    throw new Error('At most 5 questions per call.');
  }
  const project = projectId || (await localProjectFor());
  if (!project) {
    throw new Error('No projectId: pass one, or run in a checkout with .ezmodo/config.json.');
  }
  const result = await callEzmodoAPI('mcpJudge', { projectId: project, state, questions });
  return {
    answers: result?.answers || [],
    method: result?.method,
  };
}
