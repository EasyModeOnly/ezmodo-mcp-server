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
      'list of things left for them: each becomes a question in their Inbox, linked to the ' +
      'work.\n\nKINDS: "todo" = a step only a person can do (say exactly what; link to the exact ' +
      'place, as a ref for anything in ezmodo; if the API cannot do it, file that gap as a task and ' +
      'pass followUpTaskId). "question" = you need a free-text reply. "approval" = approve something ' +
      '(a design, a plan; link to it, a design by ref D:231 so its approval follows): the person ' +
      'answers on the card with Approve or Request changes ' +
      '(a note is required to request changes) and you get answer.verdict (approved | ' +
      'changes_requested), answer.picks, answer.note and a plain-words answer.text. Asking to approve a design with ' +
      'options in it? Pass them as choices, NOT lettered lines in the body: each choice gets a picker ' +
      'with your suggested option preselected, and answer.picks holds only the ones changed. A single ' +
      'choice between options is a DECISION: manage_decision create with taskId, question, choices, ' +
      'recommendation.\n\nThe title is the question itself in plain ' +
      'words a non-developer can answer; body says what, why and what each option costs. ' +
      'blocking:true holds the task until answered. The owner defaults to the person you work for. ' +
      'TEAMS: a question the person you work for cannot answer goes to the team whose topics match: ' +
      'pass topic (a topic from get_current_project_context routableTeams) or teamId, and routeReason ' +
      'in your words; an unknown topic is refused with the valid ones. "route" moves an open ' +
      'question to another team. Tell the person you work for where you sent it. ' +
      'Read answers with list_questions (answeredSince).\n\nWAIT: when you cannot go on without the ' +
      'answer, "wait" with questionIds holds up to ~50 s and returns answered, waiting and timedOut; ' +
      'while you keep calling, their Inbox shows "waiting for your answer". On timedOut call again, ' +
      'or do other work and check list_questions later.',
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
          description: 'Where the person does it. In ezmodo pass a REF ("DOC:story-threads", "T:902", ' +
            '"web/E:7") or a webUrl from a response, never a hand-typed ezmodo URL; refs naming ' +
            'nothing you can see are refused. Anything else as a full URL.',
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
          description: 'create, route: ask this team (from get_current_project_context routableTeams) ' +
            'instead of a person; its default owner gets it, any member can answer',
        },
        topic: {
          type: 'string',
          description: 'create, route: a topic a team answers (name or tag id); resolves to that team. ' +
            'Not both teamId and topic',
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
      'approval\'s has answer.verdict, picks and note; rows carry its choices). ' +
      'answeredSince: only what changed since then; check on resume. unseen:true: only what ' +
      'no agent with your key has seen, then marked shown. reopened:true: the answer was taken back. ' +
      'Paged (total, hasMore).',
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
      },
    },
  },
];
