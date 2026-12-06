/**
 * The reusable link-shaped tool parameters, declared once.
 *
 * Two problems these exist to fix (E-225):
 *
 * 1. No creation tool could attach a link at CREATE time. An agent had to
 *    create the entity, then remember a second `manage_link` call — which it
 *    usually didn't, so work landed unlinked from the feature/flag/goal it
 *    belonged to. `LINKS_ARRAY_SCHEMA` gives every `create` action a `links`
 *    param so the graph edge is born with the entity.
 *
 * 2. Six tool files inlined a stale 4-type `['task','epic','project','document']`
 *    enum on addRelatedItem/removeRelatedItem that predated LINKABLE_TYPES, so
 *    a task could not be given a related design or decision except through
 *    `manage_link`. `RELATED_ITEM_SCHEMA` is the drop-in replacement.
 *
 * Everything here reuses the shared `LINKABLE_TYPES` array BY REFERENCE — the
 * `link-params` test asserts identity, not equality, so a copy that happens to
 * agree today cannot silently drift tomorrow.
 */

import { LINKABLE_TYPES } from './linkable-types.js';

/** Link semantics an agent may request. Mirrors links.LinkType in the Go API. */
export const LINK_TYPES = ['relates_to', 'blocked_by'];

/**
 * One link to attach, as used inside `links: [...]`. Mirrors the node shape
 * already carried by manage_feature's apply_init (`links:[{targetType,targetId}]`).
 */
export const LINK_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    // targetType/targetId carry no prose: the names and the enum say it, and
    // this item is repeated in every tool with a `links` param (T:4221).
    targetType: {
      type: 'string',
      enum: LINKABLE_TYPES,
    },
    targetId: {
      type: 'string',
    },
    linkType: {
      type: 'string',
      enum: LINK_TYPES,
      default: 'relates_to',
      description: 'blocked_by: source is blocked by target (task→task or epic→epic only)',
    },
  },
  required: ['targetType', 'targetId'],
};

/**
 * The `links` array parameter. Attach on create so the entity is born
 * connected — no follow-up manage_link round trip, and no orphan work.
 *
 * Best-effort by contract: a link that fails is reported back in
 * `links.failed` on the response, it never fails the entity create.
 */
export const LINKS_ARRAY_SCHEMA = {
  type: 'array',
  items: LINK_ITEM_SCHEMA,
  description:
    'Link on create, e.g. the feature this advances: [{targetType:"feature", targetId}]. ' +
    'Work not linked at creation rarely gets linked later. Best-effort: failures come back in ' +
    '`links.failed`, never failing the create.',
};

/**
 * A single cross-entity related item — the shape used by the legacy
 * addRelatedItem / removeRelatedItem update params. Kept working, but
 * deprecated in favour of `addLinks` / `removeLinks`.
 */
export const RELATED_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: LINKABLE_TYPES,
    },
    id: {
      type: 'string',
    },
  },
  required: ['type', 'id'],
};
