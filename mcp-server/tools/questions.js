/**
 * Question Tools (E-333 #3829)
 *
 * When you need something from a person, ask a question on the task it holds
 * up instead of ending your session with a "still on you" list. The person
 * answers it from their Inbox in the web app; you read the answer back with
 * list_questions.
 *
 * Kinds: "todo" (a step only a person can do, with a deep link to the exact
 * place), "question" (a free-text reply), "approval" (approve something, such
 * as a design: answered on the card with Approve or Request changes, a note
 * and picks among the structured `choices` you pass, T:4380). A DECISION
 * (options plus a recommendation) is a decision to make: ask it with
 * manage_decision action "create" and taskId.
 *
 * Subject (T:4944): a question records the entity it asks about as
 * subject {type, id}. Only "design" today: set from a link that names a
 * design (its D: ref or its page URL), or from subjectType/subjectId. A
 * design's approval state is read from the approvals about it (T:4945).
 */

export const QUESTION_TOOLS = [
  {
    name: 'manage_question',
    description: 'Ask a person something on the task (or epic) it holds up, instead of ending a session with a ' +
      'list of things left for them: each becomes a question in their Inbox, linked to the work. The title ' +
      'is the question in plain words a non-developer can answer.\n\nKINDS: "todo" = a step only a person ' +
      'can do (say exactly what; link the exact place; if the API cannot do it, file that gap as a task ' +
      'and pass followUpTaskId). "question" = a free-text reply. "approval" = approve something (link it; a ' +
      'design by ref D:231 so its approval follows): answered with Approve or Request changes (with a ' +
      'note), you get answer.verdict (approved | changes_requested), picks (changed ones only), note ' +
      'and a plain-words text. ' +
      'Options inside what you ask approved go in choices, NOT lettered lines in the body. A single choice ' +
      'between options is a DECISION: manage_decision create with taskId.\n\nTEAMS: what the person you ' +
      'work for cannot answer goes to the team whose topics match (topic or teamId, routeReason); an ' +
      'unknown topic is refused with the valid ones. "route" moves an open question; tell your person where ' +
      'it went. Read answers with list_questions (answeredSince).\n\nWAIT: when you cannot go on without ' +
      'the answer, "wait" (questionIds) holds up to ~50 s and returns answered, waiting and timedOut; their ' +
      'Inbox shows "waiting for your answer" meanwhile. On timedOut call again, or work on and check later.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['create', 'update', 'withdraw', 'wait', 'route'],
          description: 'create (taskId or epicId, kind, title), update (questionId + fields), withdraw ' +
            '(questionId), wait (questionIds), route (questionId + teamId or topic)',
        },
        questionId: {
          type: 'string',
          description: 'update, withdraw',
        },
        questionIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'wait: the questions or decisions you are waiting on, max 20',
        },
        timeoutSeconds: {
          type: 'number',
          description: 'wait: 1-50 seconds (default 50)',
        },
        taskId: {
          type: 'string',
          description: 'create: prefer the task the answer unblocks',
        },
        epicId: {
          type: 'string',
          description: 'create: when no single task is held up',
        },
        kind: {
          type: 'string',
          enum: ['todo', 'question', 'approval'],
          description: 'create',
        },
        title: {
          type: 'string',
          description: 'One plain line (create, update)',
        },
        body: {
          type: 'string',
          description: 'Markdown: what, why, what each option costs',
        },
        link: {
          type: 'string',
          description: 'Where the person does it: a REF ("DOC:story-threads", "T:902", "web/E:7") or a webUrl ' +
            'from a response, never a hand-typed ezmodo URL; anything outside ezmodo as a full URL.',
        },
        subjectId: {
          type: 'string',
          description: 'Design (D:231 or id) it asks about, if link is not it; "" clears',
        },
        blocking: {
          type: 'boolean',
          description: 'true holds the task blocked until answered; false releases it',
        },
        ownerId: {
          type: 'string',
          description: 'Who answers; default the person you work for',
        },
        teamId: {
          type: 'string',
          description: 'create, route: ask this team (routableTeams from get_current_project_context); its ' +
            'default owner gets it, any member can answer',
        },
        topic: {
          type: 'string',
          description: 'create, route: a topic a team answers (name or tag id); not with teamId',
        },
        routeReason: {
          type: 'string',
          description: 'create, route: why this team, in a sentence; shown to them',
        },
        note: {
          type: 'string',
          description: 'route: an optional note for the team it moves to',
        },
        sessionId: {
          type: 'string',
          description: 'create: optional; the local server fills in its own',
        },
        followUpTaskId: {
          type: 'string',
          description: 'The task you filed to do this yourself next time (e.g. the API gap); "" clears it',
        },
        choices: {
          type: 'array',
          maxItems: 10,
          description: 'approval only (create, or update while open; [] clears): what you ask approved, ' +
            'one row per choice on the card, each with 2-6 options and the one you suggest. Ids unique, ' +
            'max 40 chars; labels max 200.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Short id, e.g. "A"' },
              label: { type: 'string', description: 'What is being chosen' },
              options: {
                type: 'array',
                minItems: 2,
                maxItems: 6,
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    label: { type: 'string' },
                  },
                  required: ['id', 'label'],
                },
              },
              suggested: { type: 'string', description: 'The option id you suggest; preselected' },
            },
            required: ['id', 'label', 'options', 'suggested'],
          },
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'list_questions',
    description: 'Questions and decisions to make on a task (taskId), an epic and its tasks (epicId), or asked ' +
      'with your key (organizationId), with status, blocking and the answer once there is one (an ' +
      'approval\'s has answer.verdict, picks and note). Check answeredSince on resume. ' +
      'reopened:true: the answer was taken back. Paged (total, hasMore). ' +
      'report:true with organizationId: instead, questions asked of teams by team and by asker, ' +
      'median time to claim and answer, and the longest waiting.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'On this task' },
        epicId: { type: 'string', description: 'On this epic and its tasks' },
        organizationId: {
          type: 'string',
          description: 'Without taskId or epicId: your key\'s, in projectId (default: this checkout\'s, ' +
            'else all projects)',
        },
        projectId: { type: 'string' },
        answeredSince: {
          type: 'string',
          description: 'ISO 8601: only what changed since then',
        },
        status: {
          type: 'string',
          enum: ['open'],
          description: 'Only open ones. Omit for every status.',
        },
        unseen: {
          type: 'boolean',
          description: 'Only what no agent with your key was shown, then mark it shown',
        },
        limit: { type: 'number', description: 'Page size (default 50, max 200)' },
        offset: { type: 'number', description: 'Rows to skip (default 0)' },
        report: {
          type: 'boolean',
          description: 'The team routing report for organizationId (projectId: one project, else every ' +
            'project you can read)',
        },
        days: { type: 'number', description: 'With report: the window in days (default 30, max 365)' },
      },
    },
  },
];
