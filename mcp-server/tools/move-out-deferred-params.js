/**
 * The move_out_deferred parameters (#3819), shared by manage_milestone and
 * manage_epic so the two actions cannot drift apart.
 */

export const MOVE_OUT_TARGET_TYPES = ['follow_up', 'epic', 'backlog', 'cancel'];

export const MOVE_OUT_DEFERRED_DESCRIPTION =
  '"move_out_deferred" moves deferred tasks (taskIds, or all:true for every one in scope) to target ' +
  '{type:"follow_up", milestoneId?}: a copy of each task\'s epic, "E:<n> follow-up: <title>", linked back ' +
  '(an open one in that milestone is reused); {type:"epic", epicId}; {type:"backlog"}, out of any ' +
  'milestone; or {type:"cancel", reason}. Moved tasks get back their pre-defer status (else backlog).';

export const MOVE_OUT_DEFERRED_PROPERTIES = {
  taskIds: {
    type: 'array',
    items: { type: 'string' },
    description: 'move_out_deferred: deferred tasks in scope, or pass all:true',
  },
  all: {
    type: 'boolean',
    description: 'move_out_deferred: move every deferred task in scope',
  },
  target: {
    type: 'object',
    description: 'move_out_deferred: where the tasks go',
    properties: {
      type: { type: 'string', enum: MOVE_OUT_TARGET_TYPES },
      milestoneId: { type: 'string', description: 'follow_up: the follow-up epic\'s milestone (id or slug); omit for none' },
      epicId: { type: 'string', description: 'epic: the epic the tasks join' },
      reason: { type: 'string', description: 'cancel: why (required)' },
    },
    required: ['type'],
  },
};
