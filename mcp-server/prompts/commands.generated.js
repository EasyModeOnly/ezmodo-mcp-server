/**
 * GENERATED FILE — DO NOT EDIT.
 *
 * Extracted from plugins/ezmodo/commands/ by scripts/build-prompts.mjs.
 * Edit the command, then run:
 *
 *   npm run generate:prompts --workspace=@ezmodo/mcp-server
 *
 * __tests__/prompts.test.js fails if this drifts from the commands.
 */

export const COMMAND_PROMPTS = [
  {
    "name": "start",
    "description": "Create an EzModo task for what you are about to build, and start it",
    "argumentHint": "[what you are about to work on]",
    "surfaces": [
      "local",
      "remote"
    ],
    "body": "Start tracked work on: **$ARGUMENTS**\n\nFollow the work-tracking contract in this server's instructions. In short:\n\n1. `get_current_project_context()` — cache the `projectId`, note the tags and\n   `terminology`.\n2. `get_context` with a keyword query drawn from the request above. Read what\n   comes back before writing anything: it tells you which files exist, what\n   patterns they follow, and what the change will touch.\n3. `resolve_links` on the paths you expect to change. A feature you did not\n   expect means the work is broader than the request sounds.\n4. Create the work:\n   - **Single scope** (a fix, a small feature, a config or docs change) —\n     `manage_task action:\"create\"` with `status:\"in_progress\"`, a description\n     that says why/where/how, steps that name real files, `changedFiles` for\n     the paths involved, a `links` entry for the feature it advances, and the\n     right `taskType`.\n   - **Multi scope** (spanning several parts of the codebase, or a large refactor) — `manage_epic\n     action:\"create\"` with its child tasks in the same request, ordered by\n     dependency.\n\nThen report the task number and web URL and begin. Do not edit anything before\nthe task exists — a task created afterwards is a task written from memory.\n\nIf no `.ezmodo/config.json` is found, say so and stop rather than guessing at a\nproject."
  },
  {
    "name": "resume",
    "description": "Load an EzModo task or epic by number and continue where the last session stopped",
    "argumentHint": "<task number, epic number, or id>",
    "surfaces": [
      "local",
      "remote"
    ],
    "body": "Resume: **$ARGUMENTS**\n\nLoad it **directly** — `get_task` (with `taskNumber` + `projectId`, or `taskId`)\nor `get_epic`. Do not search; a number or id is an exact address, and\n`search_tasks` / `search_epics` are for when you have neither.\n\nYou will need the `projectId` from `get_current_project_context()` to resolve a\ntask number.\n\nThen, before doing anything:\n\n0. **Review feedback first.** If the task was sent back from review it is\n   `in_progress` again, with the reviewer's feedback as a `context` knowledge\n   item tagged `review-feedback` (or a `reviewFeedback` field). Read the\n   newest one first and treat every point as required work: it overrides the\n   plan the last session was following. When you resubmit, say in\n   `completionNotes` how each point was handled.\n1. **Answers to your questions next.** If `get_task` leads with\n   `answeredWhileAway`, the person answered, did, marked not needed\n   (`rejected` on a decision) or reopened (`reopened:true`: they took an\n   answer back) questions while no session was running. Act on those before\n   the rest; each is shown only once.\n2. Read **every** knowledge item. That is where the previous session put its\n   reasoning — root causes, decisions and what they rejected, blockers.\n3. Look for knowledge tagged `progress-checkpoint` for the latest status.\n4. Note which steps are already complete. Do not redo them.\n\nReport back: what the task is, any review feedback and what it asks for,\nany answers that came in and what they change,\nwhat has been done, what the last session learned that changes how you would\napproach the rest, and which step you are picking up. Then continue from there, following the work-tracking contract in this server's instructions for the rest.\n\nIf the task is already `in_review` or `completed`, say so and ask before\nreopening it."
  },
  {
    "name": "submit",
    "description": "Finish the active EzModo task — steps, knowledge, commit links, then in_review",
    "argumentHint": "[anything to note in the completion summary]",
    "surfaces": [
      "local"
    ],
    "body": "Close out the active task.\n\nHEAD: run `git rev-parse HEAD` and use its output\nRecent commits: run `git log --oneline -5` and use its output\n\nWork through, in order:\n\n1. **Steps** — `toggleSteps` for everything now done. If work happened that no\n   step covered, `addStep` it first rather than leaving it unrecorded. If a step\n   was deliberately not done, leave it open and say why in the notes.\n2. **Knowledge** — `addKnowledge` for anything the next session would have to\n   rediscover: root causes (`fact`), decisions and what they rejected\n   (`decision`), blockers (`fact`). Specific: file paths, function names, exact\n   error messages.\n3. **Commits** — `link_commit` for every commit not yet linked, using the full\n   40-character SHA above. A short SHA is rejected. Then write summaries for any\n   `manifest.needsSummary` paths it returns with `update_manifest_entries`.\n4. **Link suggestions** — check `list_agent_suggestions action:\"link\"` for this\n   task and clear the queue with `resolve_link_suggestions`. Reject with a real\n   reason; leaving them pending is the only wrong outcome.\n5. **How to verify, as test cases.** The reviewer checks your work against the\n   task's linked test cases and records Pass/Fail before approving. Create 1-3\n   manual cases (`manage_test_case action:\"create\"`, `originTaskId` = this\n   task) whose `steps` tell a person exactly what to do and what they should\n   see, without reading the code. Update existing linked cases rather than\n   duplicating them. Skip only when nothing is observable (a pure refactor),\n   and say so in the notes. If `autoGenerateTestCases` is true in the project\n   context, also write the 3-6 case suite (happy path, edges, errors).\n6. **How it works** — write it yourself. Call `manage_task\n   action:\"how_it_works_context\"` first: it returns the task's `intent` and\n   `sources[]`, the only refs the server accepts. Then `manage_task\n   action:\"apply_how_it_works\"` with `markdown` saying what the change does now,\n   and `sources` whose claims cite refs copied from `sources[].ref`. Check the\n   response for claims it marked `unverified` and fix them. Last task of an epic, or the work changed what a feature does? Do\n   the same for the epic or feature. Never `generate_how_it_works` — that bills\n   the user for what you can write. See the work-tracking contract in this server's instructions.\n7. **Anything left for a person? Ask it on the task.** Each thing only a\n   person can do or decide becomes a question, not a line in your last\n   message: `manage_decision action:\"create\"` with `taskId`, `question`,\n   `choices` and a `recommendation` when there are options;\n   `manage_question action:\"create\"` with `kind` `todo` (and a deep `link` to\n   the exact place), `question` or `approval` otherwise (an approval of a\n   design passes its ref, `link:\"D:162\"`, so the design's approval follows\n   the answer, and any options in it as `choices`). `blocking:true` if\n   the task can't go on without it. If you are asking only because the API\n   can't do something, file that gap as a task too and name it in the\n   question. See the work-tracking contract in this server's instructions, \"Things only a person\n   can do\".\n8. **Submit** — `manage_task action:\"update\"` with `status:\"in_review\"` and\n   `completionNotes`. The notes are stored with the submission and shown on\n   the reviewer's row. If this is a resubmission after review feedback, say\n   how each point of the feedback was handled.\n9. **Report** — your final message names the questions you asked (kind and\n   title, one per line) and links the person's Inbox\n   (`https://ezmodo.com/<orgSlug>/inbox?types=questions`), plus any API-gap task you filed.\n   Never end with a \"Still on you:\" or \"You'll need to…\" list.\n\nThe notes are the deliverable. They must say what was done, what was verified\nand how, and — explicitly — anything in scope that was **not** done and why.\nA summary that omits the gap is worse than none, because the reviewer trusts it.\n\nCite other work by ref, as plain text: T:123, E:45, DEC:4, web/T:42 (another\nproject). Never `#123` or `E-123`, in the notes, knowledge or commit messages.\n\nDo **not** call `manage_task action:\"complete\"`. A human completes the task.\n\nAnything to include: $ARGUMENTS"
  },
  {
    "name": "untracked",
    "description": "Retroactively capture work already in progress that has no EzModo task",
    "argumentHint": "[what the work was, if the diff does not make it obvious]",
    "surfaces": [
      "local",
      "remote"
    ],
    "body": "Capture the current uncommitted work as a task.\n\nCurrent branch: run `git rev-parse --abbrev-ref HEAD` and use its output\nChanged files: run `git status --porcelain` and use its output\n\nUse `report_untracked_work` with:\n\n- `projectId` from `get_current_project_context()`\n- `title` — concise, describing what was actually done\n- `description` — what and **why**. Do not restate the branch or file list; they\n  are appended automatically as evidence.\n- `changedFiles` — the paths above\n- `branch` — as above\n- `origin`:\n  - `discovered` — found while working on another task (set `discoveredDuringTaskId`)\n  - `scope-creep` — went beyond the active task's scope (set `discoveredDuringTaskId`)\n  - `rework` — redoing prior work\n  - `untracked` — unplanned standalone work (the default)\n\nIf there is an active task in this session, prefer `discovered` or\n`scope-creep` and link it — the discovery chain is the point of the\nclassification.\n\nThe new task comes back `in_progress` and becomes the active one. Track against\nit for the rest of the work.\n\nExtra context from the user, if any: $ARGUMENTS"
  },
  {
    "name": "catch-up",
    "description": "Catch up on what happened in this project — completed, blocked, new work, decisions",
    "argumentHint": "[how far back, e.g. 3d, 2w, or a date — default 7 days]",
    "surfaces": [
      "local",
      "remote"
    ],
    "body": "Catch me up: **$ARGUMENTS**\n\nCall `catch_up` with scope `project` (the default; it uses this checkout's\nproject). Take `since` from the argument above — a relative duration such as\n`3d`, `2w` or `1m`, or a date. With no argument, leave `since` out and the\nserver covers the last 7 days. If the argument names an epic (E:12, or the older E-12), use scope\n`epic` with its `epicId` instead.\n\n`totals` always counts the whole window. What comes back depends on its size:\n\n- **`items`** — a small window, inline. Use it as is.\n- **A file path** under `.ezmodo/catch-up/` plus `highlights` — a large window\n  in a checkout. Start from the highlights, then read the file in chunks only as\n  far as you need. Do not read it whole.\n- **`nextCursor`** — a large window over the remote connector. Pass it back as\n  `cursor` for the next page, as far as you need.\n\nezmodo does not write the summary; you do. Write it for the person, short and\nmost important first:\n\n1. **Completed** — what shipped or reached `in_review`.\n2. **Blocked** — what is stuck, and on what, if the activity says.\n3. **New work** — tasks and epics created.\n4. **Decisions** — choices recorded, and anything that changed direction.\n\nName everything by ref (T:42, E:7) so the person can ask about it. Leave out\nwhat is routine. Say plainly when the window was quiet rather than padding it.\n\nThen offer to drill into anything — `get_task` / `get_epic` by number, never a\nsearch."
  },
  {
    "name": "release",
    "description": "Bump versions for a release from each deliverable's version settings, or detect how this repo versions",
    "argumentHint": "[version | deliverable version | run id | detect]",
    "surfaces": [
      "local"
    ],
    "body": "Release: **$ARGUMENTS**\n\n1. `get_current_project_context()`: cache the `projectId`. With no\n   `.ezmodo/config.json`, say so and stop.\n2. Work out what was asked:\n   - **`detect`** (or nothing, when no deliverable has its versioning set up):\n     read the repo and propose versioning per deliverable. Write nothing until\n     the user confirms, then save each with `manage_deliverable\n     action:\"update\"` and the whole `versioning` object.\n   - **A run id**: `manage_release action:\"run_status\"` with that `runId`. The\n     rows with `waitingOn: \"manual_bump\"` are the ones to bump, at their\n     `version`, and the rows sharing a `bumpGroup` go together.\n   - **A version** (`1.6.0`): apply it to every deliverable the user names, or\n     ask which. **`<deliverable> <version>`** names one.\n3. `manage_deliverable action:\"list\"` and read each deliverable's\n   `versioning`. Bump every member of a bump group at the same version: the\n   same `bumpGroup`, or a shared file.\n4. Check the version with `manage_deliverable action:\"versions\"`\n   (`deliverable`, `check`). Stop on a version that is invalid or not newer.\n5. Bump each deliverable according to its `source`:\n   - `files`: with a connected repo (`manage_deliverable\n     action:\"version_on_main\"` returns a `repo`), offer `manage_deliverable\n     action:\"bump\"` so EzModo opens the PR. Otherwise edit the files yourself:\n     a branch `release/<key>-v<version>`, one commit per deliverable\n     with the message \"chore(<key>): bump version to v<version>\", push, and\n     open a PR.\n   - `tags`: create the tag from `tagPattern` on the merged commit. Push it\n     only when the user says so.\n   - `ezmodo`: nothing to commit. CI asks for the version, and\n     `manage_deliverable action:\"next_version\"` shows it.\n   - `unknown`: offer `detect` first.\n6. Report what you did: the PR link or tag, each file with its old and new\n   version, and anything you skipped and why. Do not merge the PR, start a\n   release run or approve anything unless the user explicitly asks."
  }
];
