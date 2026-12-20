/**
 * The one sentence that tells an agent how to cite other work (E-335, T:3928).
 *
 * Shared because three tools write the text refs live in — manage_task,
 * manage_epic and create_tasks — and three copies of a grammar hint drift. The
 * grammar itself is docs/internal/GLOSSARY.md § References; keep this to the
 * canonical form only, since descriptions are paid for on every call.
 */
export const REF_HINT =
  'Cite work by ref in plain text, not backticks: T:123 task, E:45 epic, D:12 design, DEC:4 decision, ' +
  'web/T:42 other project; never #123 or E-123. Refs in text become links.';

/**
 * The BYO-agent how-it-works hint (E-283), shared by manage_task, manage_epic
 * and manage_feature's `action` for the same reason as REF_HINT (T:4959).
 */
export const HOW_IT_WORKS_HINT =
  '"how_it_works_context" + "apply_how_it_works" save your own summary; prefer them to ' +
  '"generate_how_it_works" (server AI quota).';
