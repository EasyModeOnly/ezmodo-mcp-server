/**
 * Concept Alias Extractor
 *
 * Auto-generates concept aliases by parsing:
 * - Next.js route paths -> user-facing page names
 * - Sidebar navigation items -> product terminology
 * - Known domain concepts from the manifest
 */
import * as fs from 'fs';
import * as path from 'path';
/**
 * Extract concept aliases from a project.
 */
export function extractConceptAliases(projectRoot) {
  const aliases = [];
  // 1. Parse Next.js app router pages
  aliases.push(...extractNextJsRoutes(projectRoot));
  // 2. Add well-known product concepts
  aliases.push(...getWellKnownConcepts());
  // Deduplicate by alias name
  const seen = new Set();
  return aliases.filter((a) => {
    const key = a.alias.toLowerCase();
    if (seen.has(key))
      return false;
    seen.add(key);
    return true;
  });
}
function extractNextJsRoutes(projectRoot) {
  const aliases = [];
  const appDir = path.join(projectRoot, 'web', 'src', 'app');
  if (!fs.existsSync(appDir))
    return aliases;
    // Walk the app directory for page.tsx files
  function walkRoutes(dir, routePath) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    }
    catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules')
        continue;
      if (entry.isDirectory()) {
        // Skip route groups like (public)
        const segment = entry.name.startsWith('(') ? '' : entry.name;
        const newRoute = segment ? `${routePath}/${segment}` : routePath;
        walkRoutes(path.join(dir, entry.name), newRoute);
      }
      else if (entry.name === 'page.tsx' || entry.name === 'page.ts') {
        const filePath = path.relative(projectRoot, path.join(dir, entry.name));
        const routeName = routePath || '/';
        // Convert route path to a readable name
        // /[orgSlug]/projects -> "Projects"
        // /[orgSlug]/sprints/board -> "Sprint Board"
        const segments = routeName.split('/').filter((s) => s && !s.startsWith('['));
        if (segments.length === 0)
          continue;
        const name = segments.map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
        if (name) {
          aliases.push({
            alias: name.toLowerCase(),
            alternateNames: generateAlternateNames(name, segments),
            targets: [filePath],
            description: `Page at route ${routeName}`,
          });
        }
      }
    }
  }
  walkRoutes(appDir, '');
  return aliases;
}
function generateAlternateNames(name, segments) {
  const alts = [];
  // Add individual segments as alternates
  for (const seg of segments) {
    if (seg.length > 2)
      alts.push(seg.toLowerCase());
  }
  // Add common variations
  const lower = name.toLowerCase();
  if (lower.includes('sprint'))
    alts.push('board', 'kanban');
  if (lower.includes('project'))
    alts.push('project list');
  if (lower.includes('setting'))
    alts.push('preferences', 'config');
  if (lower.includes('goal'))
    alts.push('objectives', 'OKRs');
  return [...new Set(alts)];
}
/**
 * Well-known product concepts that don't map cleanly from routes.
 * These are the most common terminology mismatches.
 */
function getWellKnownConcepts() {
  return [
    {
      alias: 'dashboard',
      alternateNames: ['home', 'home page', 'today', 'today page', 'main page', 'landing'],
      targets: ['web/src/app/[orgSlug]/page.tsx', 'web/src/components/today/'],
      description: 'The main org home page (labeled \'Today\' in the sidebar)',
    },
    {
      alias: 'sprint board',
      alternateNames: ['board', 'kanban', 'kanban board', 'sprint view', 'scrum board'],
      targets: [
        'web/src/app/[orgSlug]/sprints/board/page.tsx',
        'web/src/components/sprints/sprint-board.tsx',
      ],
      description: 'Cross-project sprint kanban board',
    },
    {
      alias: 'task list',
      alternateNames: ['tasks', 'task view', 'backlog', 'todo list'],
      targets: [
        'web/src/app/[orgSlug]/projects/[projectSlug]/page.tsx',
        'web/src/components/tasks/',
      ],
      description: 'Project task list view',
    },
    {
      alias: 'tour',
      alternateNames: [
        'onboarding tour',
        'product tour',
        'guided tour',
        'walkthrough',
        'getting started',
      ],
      targets: [
        'web/src/lib/onboarding-tours.tsx',
        'web/src/components/onboarding/auto-tour.tsx',
        'web/src/components/onboarding/tour-wrapper.tsx',
        'web/src/components/onboarding/tour-trigger.tsx',
      ],
      description: 'Shepherd.js product tours and onboarding flows',
    },
    {
      alias: 'settings',
      alternateNames: [
        'preferences',
        'account settings',
        'org settings',
        'workspace settings',
      ],
      targets: ['web/src/app/[orgSlug]/settings/', 'web/src/components/settings/'],
      description: 'Organization and user settings pages',
    },
    {
      alias: 'billing',
      alternateNames: ['subscription', 'plans', 'pricing', 'payment', 'upgrade'],
      targets: [
        'web/src/app/[orgSlug]/settings/billing/page.tsx',
        'web/src/components/billing/',
        'web/src/services/billing.service.ts',
      ],
      description: 'Billing, subscription management, and plan upgrades',
    },
    {
      alias: 'epic',
      alternateNames: ['epics', 'milestone', 'epic view', 'epic list'],
      targets: [
        'web/src/app/[orgSlug]/projects/[projectSlug]/epics/page.tsx',
        'web/src/components/epics/',
      ],
      description: 'Project-scoped epic milestones',
    },
    {
      alias: 'docs',
      alternateNames: ['documents', 'documentation', 'wiki', 'knowledge base'],
      targets: [
        'web/src/app/[orgSlug]/projects/[projectSlug]/docs/page.tsx',
        'web/src/components/documents/',
      ],
      description: 'Project documentation and knowledge base',
    },
    {
      alias: 'ai features',
      alternateNames: ['ai', 'intelligence', 'smart features', 'ai insights', 'command center'],
      targets: ['web/src/components/ai/', 'web/src/services/ai/', 'api/internal/core/ai/'],
      description: 'AI-powered features: insights, auto-schedule, command center',
    },
    {
      alias: 'notifications',
      alternateNames: ['alerts', 'inbox', 'notification center'],
      targets: [
        'web/src/components/notifications/',
        'web/src/services/notifications.service.ts',
      ],
      description: 'User notification system',
    },
  ];
}
