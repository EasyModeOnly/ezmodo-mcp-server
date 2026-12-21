/**
 * Static analysis of one file for the context manifest: type, language,
 * layer, domain, tags, exports and a first-pass summary read from the file's
 * own comments. Ported from scripts/context-manifest/analyzer.ts (T:5012), so
 * the MCP server can generate a manifest in any checkout.
 */
import * as fs from 'fs';
import * as path from 'path';
// ============================================================================
// Type Detection
// ============================================================================
const EXTENSION_TO_LANGUAGE = {
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.go': 'go',
  '.tf': 'terraform',
  '.sh': 'shell',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.json': 'json',
  '.md': 'markdown',
  '.css': 'css',
  '.scss': 'scss',
  '.html': 'html',
  '.sql': 'sql',
  '.py': 'python',
  '.rs': 'rust',
  '.toml': 'toml',
  '.java': 'java',
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.dart': 'dart',
  '.cs': 'csharp',
  '.swift': 'swift',
  '.php': 'php',
  '.rb': 'ruby',
  '.erb': 'ruby',
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.h': 'cpp',
  '.hpp': 'cpp',
  '.hxx': 'cpp',
  '.c': 'c',
};
function detectType(relativePath, ext) {
  // Test files
  if (relativePath.includes('__tests__') ||
        relativePath.includes('__integration__') ||
        relativePath.includes('integration_test') ||
        relativePath.match(/\.(test|spec)\.(ts|tsx|js|go)$/) ||
        relativePath.match(/test_.*\.py$/) ||
        relativePath.match(/_test\.py$/) ||
        relativePath.includes('tests/') && ext === '.py' ||
        relativePath.includes('/tests/') && ext === '.rs' ||
        relativePath.endsWith('_test.rs') ||
        (relativePath.includes('src/test/') && ['.java', '.kt'].includes(ext)) ||
        relativePath.includes('Test.java') && !relativePath.includes('TestUtil') ||
        relativePath.includes('Test.kt') && !relativePath.includes('TestUtil') ||
        relativePath.endsWith('_test.dart') ||
        (relativePath.includes('/test/') && ext === '.dart') ||
        (relativePath.includes('Tests/') || relativePath.includes('Tests.cs')) && ext === '.cs' ||
        (relativePath.includes('Tests/') || relativePath.includes('Tests.swift')) && ext === '.swift' ||
        relativePath.includes('tests/') && ext === '.php' ||
        relativePath.includes('Test.php') ||
        relativePath.includes('_spec.rb') ||
        relativePath.includes('_test.rb') ||
        (relativePath.includes('spec/') && ext === '.rb') ||
        (relativePath.includes('test/') && ext === '.rb') ||
        relativePath.endsWith('_test.cpp') ||
        relativePath.endsWith('_test.cc') ||
        relativePath.includes('/test/') && ['.cpp', '.cc', '.cxx', '.h'].includes(ext) ||
        relativePath.includes('/tests/') && ['.cpp', '.cc', '.cxx', '.h'].includes(ext) ||
        relativePath.startsWith('e2e/')) {
    return 'test';
  }
  // CI/CD
  if (relativePath.startsWith('.github/workflows/'))
    return 'ci-cd';
    // Infrastructure
  if (relativePath.startsWith('infra/') || ext === '.tf')
    return 'infrastructure';
  if (relativePath.includes('Dockerfile') || relativePath.includes('docker-compose'))
    return 'infrastructure';
    // Documentation
  if (ext === '.md')
    return 'documentation';
    // Config files
  if (relativePath.includes('tsconfig') ||
        relativePath.includes('jest.config') ||
        relativePath.includes('next.config') ||
        relativePath.includes('firebase.json') ||
        relativePath.includes('firestore.rules') ||
        relativePath.includes('firestore.indexes') ||
        relativePath.includes('.eslintrc') ||
        relativePath.includes('tailwind.config') ||
        relativePath.includes('postcss.config') ||
        relativePath === 'package.json' ||
        relativePath === 'Makefile' ||
        relativePath.includes('pyproject.toml') ||
        relativePath.includes('setup.cfg') ||
        relativePath === 'Cargo.toml' ||
        relativePath.includes('Cargo.toml') ||
        relativePath === 'pom.xml' ||
        relativePath === 'build.gradle' ||
        relativePath === 'build.gradle.kts' ||
        relativePath === 'settings.gradle' ||
        relativePath === 'settings.gradle.kts' ||
        relativePath === 'gradle.properties' ||
        relativePath === 'pubspec.yaml' ||
        relativePath === 'analysis_options.yaml' ||
        relativePath.endsWith('.csproj') ||
        relativePath.endsWith('.sln') ||
        relativePath === 'Package.swift' ||
        relativePath === 'Gemfile' ||
        relativePath === 'Rakefile' ||
        relativePath === 'CMakeLists.txt' ||
        relativePath.includes('CMakeLists.txt') ||
        relativePath.endsWith('.cmake') ||
        relativePath === 'composer.json' ||
        relativePath === 'composer.lock' ||
        relativePath === 'artisan' ||
        relativePath.includes('build.yaml') ||
        relativePath === 'setup.py' ||
        relativePath === 'Pipfile' ||
        relativePath === 'requirements.txt' ||
        ext === '.yml' ||
        ext === '.yaml') {
    return 'config';
  }
  // Scripts
  if (relativePath.startsWith('scripts/') || ext === '.sh')
    return 'script';
    // Styles
  if (ext === '.css' || ext === '.scss')
    return 'style';
    // Source code (default for code files)
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.go', '.py', '.rs', '.java', '.kt', '.kts', '.dart', '.cs', '.swift', '.php', '.rb', '.cpp', '.cc', '.cxx', '.h', '.hpp', '.hxx', '.c'].includes(ext))
    return 'source';
  return 'config';
}
// ============================================================================
// Layer Detection
// ============================================================================
function detectLayer(relativePath, _content) {
  const basename = path.basename(relativePath);
  const dir = path.dirname(relativePath);
  const ext = path.extname(relativePath);
  // Go API layers
  if (dir.includes('handlers') || basename.includes('handler'))
    return 'handler';
  if (dir.includes('middleware') || basename.includes('middleware'))
    return 'middleware';
    // Frontend layers
  if (dir.includes('components/') || dir.includes('components'))
    return 'component';
  if (dir.includes('hooks/') || basename.startsWith('use'))
    return 'hook';
  if (dir.includes('contexts/') || basename.includes('context'))
    return 'context';
  if (dir.includes('app/') && relativePath.includes('page.'))
    return 'page';
  if (dir.includes('app/') && relativePath.includes('layout.'))
    return 'route';
    // Python framework layers
  if (dir.includes('views/') || basename.includes('views'))
    return 'handler';
  if (dir.includes('serializers/') || basename.includes('serializer'))
    return 'type';
  if (dir.includes('models/') || basename.includes('models'))
    return 'model';
  if (dir.includes('management/commands/'))
    return 'command';
  if (dir.includes('migrations/'))
    return 'migration';
  if (dir.includes('forms/') || basename.includes('forms'))
    return 'type';
  if (dir.includes('admin/') || basename.includes('admin'))
    return 'config';
  if (dir.includes('templatetags/'))
    return 'util';
  if (dir.includes('signals/') || basename.includes('signals'))
    return 'hook';
  if (basename === 'urls.py' || basename === 'routes.py')
    return 'route';
  if (basename === 'settings.py' || basename === 'config.py')
    return 'config';
  if (basename === 'conftest.py')
    return 'config';
    // Rust layers
  if (basename === 'lib.rs')
    return 'util';
  if (basename === 'main.rs')
    return 'handler';
  if (basename === 'mod.rs')
    return 'util';
  if (dir.includes('handlers') || dir.includes('routes') || dir.includes('api'))
    return 'handler';
  if (dir.includes('models') || dir.includes('schema'))
    return 'model';
  if (dir.includes('middleware'))
    return 'middleware';
  if (dir.includes('db') || dir.includes('repository'))
    return 'service';
    // Java/Kotlin layers
  if (basename.includes('Controller') || dir.includes('controllers/') || dir.includes('controller/'))
    return 'handler';
  if (basename.includes('Repository') || dir.includes('repositories/') || dir.includes('repository/'))
    return 'service';
  if (basename.includes('Entity') || dir.includes('entities/') || dir.includes('entity/'))
    return 'model';
  if (basename.includes('Dto') || basename.includes('DTO') || dir.includes('dto/'))
    return 'type';
  if (basename.includes('Mapper') || dir.includes('mappers/'))
    return 'util';
  if (basename.includes('Config') || dir.includes('config/') || dir.includes('configuration/'))
    return 'config';
  if (basename.includes('ViewModel') || dir.includes('viewmodel/'))
    return 'hook';
  if (basename.includes('Adapter') || dir.includes('adapters/'))
    return 'component';
  if (basename.includes('Fragment') || basename.includes('Activity') || dir.includes('ui/'))
    return 'component';
  if (basename.includes('Composable') || dir.includes('composable/'))
    return 'component';
    // Dart/Flutter layers
  if (basename.endsWith('_page.dart') || basename.endsWith('_screen.dart') || dir.includes('pages/') || dir.includes('screens/'))
    return 'page';
  if (basename.endsWith('_widget.dart') || dir.includes('widgets/'))
    return 'component';
  if (basename.endsWith('_provider.dart') || dir.includes('providers/'))
    return 'hook';
  if (basename.endsWith('_bloc.dart') || basename.endsWith('_cubit.dart') || dir.includes('bloc/') || dir.includes('cubit/'))
    return 'hook';
  if (basename.endsWith('_model.dart') || basename.endsWith('_models.dart') || dir.includes('models/'))
    return 'model';
  if (basename.endsWith('_repository.dart') || dir.includes('repositories/'))
    return 'service';
  if (dir.includes('theme/') || basename.includes('theme'))
    return 'config';
  if (dir.includes('routing/') || basename.includes('router'))
    return 'route';
  if (dir.includes('native/') || basename.includes('_ffi'))
    return 'util';
  if (dir.includes('shell/'))
    return 'component';
    // C# layers
  if (basename.includes('Controller') && ext === '.cs')
    return 'handler';
  if (basename.includes('Repository') && ext === '.cs')
    return 'service';
  if (basename.includes('Entity') && ext === '.cs')
    return 'model';
  if (basename.includes('Dto') && ext === '.cs')
    return 'type';
  if (basename.includes('Hub') && ext === '.cs')
    return 'handler';
  if (basename.includes('Middleware') && ext === '.cs')
    return 'middleware';
  if (dir.includes('ViewModels/') || dir.includes('ViewModels'))
    return 'hook';
  if (dir.includes('Migrations/'))
    return 'migration';
    // Swift layers
  if (basename.includes('ViewController') || basename.includes('View.swift'))
    return 'component';
  if (basename.includes('ViewModel') && ext === '.swift')
    return 'hook';
  if (basename.includes('Coordinator') && ext === '.swift')
    return 'route';
  if (basename.includes('Service') && ext === '.swift')
    return 'service';
  if (basename.includes('Model') && ext === '.swift')
    return 'model';
  if (basename.includes('Protocol') && ext === '.swift')
    return 'type';
    // PHP/Laravel layers
  if (dir.includes('Controllers/') || basename.includes('Controller.php'))
    return 'handler';
  if (dir.includes('Models/') && ext === '.php')
    return 'model';
  if (dir.includes('Middleware/') && ext === '.php')
    return 'middleware';
  if (dir.includes('Migrations/') && ext === '.php')
    return 'migration';
  if (dir.includes('Requests/') && ext === '.php')
    return 'type';
  if (dir.includes('Resources/') && ext === '.php')
    return 'type';
  if (dir.includes('Policies/') && ext === '.php')
    return 'middleware';
  if (dir.includes('Events/') || dir.includes('Listeners/'))
    return 'hook';
  if (dir.includes('Jobs/') || dir.includes('Mail/'))
    return 'service';
  if (dir.includes('Providers/') && ext === '.php')
    return 'config';
    // Ruby/Rails layers
  if (dir.includes('controllers/') && ext === '.rb')
    return 'handler';
  if (dir.includes('models/') && ext === '.rb')
    return 'model';
  if (dir.includes('views/') && (ext === '.rb' || ext === '.erb'))
    return 'component';
  if (dir.includes('mailers/') && ext === '.rb')
    return 'service';
  if (dir.includes('jobs/') && ext === '.rb')
    return 'service';
  if (dir.includes('serializers/') && ext === '.rb')
    return 'type';
  if (dir.includes('concerns/') && ext === '.rb')
    return 'util';
  if (dir.includes('decorators/') && ext === '.rb')
    return 'util';
  if (dir.includes('channels/') && ext === '.rb')
    return 'handler';
  if (dir.includes('migrations/') && ext === '.rb')
    return 'migration';
  if (basename === 'routes.rb' || basename === 'config.rb')
    return 'config';
    // C++ layers
  if (ext === '.h' || ext === '.hpp' || ext === '.hxx')
    return 'type';
  if (basename === 'main.cpp' || basename === 'main.cc' || basename === 'main.c')
    return 'handler';
    // Service layer
  if (dir.includes('services/') || basename.includes('service'))
    return 'service';
    // Types
  if (basename.endsWith('.types.ts') || dir.includes('types/'))
    return 'type';
    // Utilities
  if (dir.includes('lib/') || dir.includes('utils/') || basename.includes('util'))
    return 'util';
    // Config
  if (basename.includes('config'))
    return 'config';
  return undefined;
}
// ============================================================================
// Domain Detection
// ============================================================================
const DOMAIN_KEYWORDS = {
  auth: ['auth', 'login', 'signup', 'session', 'password', 'verification', 'email-verification'],
  billing: ['billing', 'stripe', 'subscription', 'payment', 'plan', 'pricing', 'usage', 'license'],
  tasks: ['task', 'tasks', 'todo', 'step', 'checklist'],
  epics: ['epic', 'epics'],
  goals: ['goal', 'goals', 'objective', 'mission'],
  projects: ['project', 'projects'],
  documents: ['document', 'documents', 'doc', 'docs', 'documentation'],
  organizations: ['organization', 'org', 'workspace'],
  teams: ['team', 'teams', 'member', 'capacity'],
  sprints: ['sprint', 'sprints', 'velocity', 'ceremony'],
  notifications: ['notification', 'notifications', 'alert'],
  analytics: ['analytics', 'metrics', 'pulse', 'health', 'insights'],
  ai: ['ai', 'gemini', 'intelligence', 'reasoning', 'auto-schedule', 'generation-job'],
  mcp: ['mcp', 'mcp-server', 'tool-definitions'],
  tags: ['tag', 'tags', 'label', 'labels'],
  views: ['view', 'views', 'kanban', 'board', 'timeline', 'calendar'],
  settings: ['settings', 'preferences', 'config'],
  onboarding: ['onboarding', 'wizard', 'setup'],
  permissions: ['permission', 'permissions', 'access', 'role', 'roles'],
  search: ['search', 'embedding', 'semantic'],
  replay: ['replay'],
  components: ['component', 'components'],
  milestones: ['milestone', 'milestones'],
  backlog: ['backlog'],
  attachments: ['attachment', 'attachments', 'upload', 'storage', 'file'],
  comments: ['comment', 'comments'],
  history: ['history', 'changelog', 'audit'],
};
function detectDomain(relativePath, _content) {
  const lowerPath = relativePath.toLowerCase();
  // Path-based detection only — more reliable than content scanning
  // which produces too many false positives (e.g., a Dockerfile mentioning "docs")
  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    for (const keyword of keywords) {
      // Match as a path segment (between slashes or at boundaries)
      const segmentPattern = new RegExp(`(^|/)${keyword}s?(/|\\.|$|-|_)`, 'i');
      if (segmentPattern.test(lowerPath))
        return domain;
    }
  }
  return undefined;
}
// ============================================================================
// Tag Inference
// ============================================================================
function inferTags(relativePath, content, type, layer, domain) {
  const tags = [];
  const ext = path.extname(relativePath);
  // Add type as tag
  tags.push(type);
  // Add layer as tag
  if (layer)
    tags.push(layer);
    // Add domain as tag
  if (domain)
    tags.push(domain);
    // Workspace-level tags
  if (relativePath.startsWith('web/'))
    tags.push('frontend');
  else if (relativePath.startsWith('api/'))
    tags.push('api');
  else if (relativePath.startsWith('functions/'))
    tags.push('functions');
  else if (relativePath.startsWith('mcp-server/'))
    tags.push('mcp-server');
  else if (relativePath.startsWith('cli/'))
    tags.push('cli');
  else if (relativePath.startsWith('packages/types/'))
    tags.push('types');
  else if (relativePath.startsWith('infra/'))
    tags.push('infrastructure');
  else if (relativePath.startsWith('e2e/'))
    tags.push('e2e');
  else if (relativePath.startsWith('.github/'))
    tags.push('ci-cd');
  else if (relativePath.startsWith('scripts/'))
    tags.push('scripts');
  else if (relativePath.startsWith('docs/'))
    tags.push('docs');
    // Technology tags — only for source/test files that actually USE these technologies
    // (skip for scripts/docs that merely mention them as strings)
  if (type === 'source' || type === 'test') {
    if (content.includes('firebase') || content.includes('Firebase'))
      tags.push('firebase');
    if (content.includes('Firestore') || content.includes('firestore'))
      tags.push('firestore');
    if (content.includes('React') || content.includes('useState') || content.includes('useEffect'))
      tags.push('react');
    if (content.includes('tailwind') || content.includes('Tailwind'))
      tags.push('tailwind');
    if (content.includes('Stripe') || content.includes('stripe'))
      tags.push('stripe');
    if (content.includes('django') || content.includes('Django'))
      tags.push('django');
    if (content.includes('flask') || content.includes('Flask'))
      tags.push('flask');
    if (content.includes('fastapi') || content.includes('FastAPI'))
      tags.push('fastapi');
    if (content.includes('pytest') || content.includes('unittest'))
      tags.push('pytest');
    if (content.includes('pandas') || content.includes('numpy') || content.includes('torch'))
      tags.push('ml');
    if (content.includes('tokio') || content.includes('async_std'))
      tags.push('async-runtime');
    if (content.includes('serde') || content.includes('Serialize') || content.includes('Deserialize'))
      tags.push('serde');
    if (content.includes('actix') || content.includes('axum') || content.includes('warp') || content.includes('rocket'))
      tags.push('web-framework');
    if (content.includes('sqlx') || content.includes('diesel'))
      tags.push('database');
    if (content.includes('@SpringBootApplication') || content.includes('@RestController') || content.includes('springframework'))
      tags.push('spring');
    if (content.includes('@Entity') || content.includes('@Table') || content.includes('hibernate'))
      tags.push('jpa');
    if (content.includes('@Composable') || content.includes('androidx.compose'))
      tags.push('jetpack-compose');
    if (content.includes('@Module') || content.includes('@Inject') || content.includes('dagger') || content.includes('hilt'))
      tags.push('dependency-injection');
    if (content.includes('coroutineScope') || content.includes('suspend fun') || content.includes('kotlinx.coroutines'))
      tags.push('coroutines');
    if (content.includes('flutter') || content.includes('Flutter') || content.includes('package:flutter'))
      tags.push('flutter');
    if (content.includes('riverpod') || content.includes('Riverpod'))
      tags.push('riverpod');
    if (content.includes('bloc') || content.includes('Bloc') || content.includes('Cubit'))
      tags.push('bloc');
    if (content.includes('freezed') || content.includes('@freezed'))
      tags.push('freezed');
    if (content.includes('go_router') || content.includes('GoRouter'))
      tags.push('go-router');
    // C#
    if (content.includes('Microsoft.AspNetCore') || content.includes('[ApiController]'))
      tags.push('aspnet');
    if (content.includes('EntityFramework') || content.includes('[DbContext]'))
      tags.push('ef-core');
    if (content.includes('SignalR') || content.includes('[Hub]'))
      tags.push('signalr');
    // Swift
    if (content.includes('SwiftUI') || content.includes('import SwiftUI'))
      tags.push('swiftui');
    if (content.includes('UIKit') || content.includes('import UIKit'))
      tags.push('uikit');
    if (content.includes('Vapor') || content.includes('import Vapor'))
      tags.push('vapor');
    // PHP
    if (content.includes('Laravel') || content.includes('Illuminate\\'))
      tags.push('laravel');
    if (content.includes('Symfony\\'))
      tags.push('symfony');
    if (content.includes('Eloquent') || content.includes('Model'))
      tags.push('eloquent');
    // Ruby
    if (content.includes('Rails') || content.includes('ApplicationRecord') || content.includes('ActionController'))
      tags.push('rails');
    if (content.includes('RSpec') || content.includes('describe') && ext === '.rb')
      tags.push('rspec');
    if (content.includes('Sidekiq') || content.includes('ActiveJob'))
      tags.push('background-jobs');
    // C++
    if (content.includes('gtest') || content.includes('TEST_F') || content.includes('TEST('))
      tags.push('gtest');
    if (content.includes('catch2') || content.includes('CATCH_'))
      tags.push('catch2');
    if (content.includes('boost::') || content.includes('#include <boost/'))
      tags.push('boost');
    if (content.includes('std::thread') || content.includes('std::async') || content.includes('std::mutex'))
      tags.push('concurrency');
  }
  // Test specificity
  if (type === 'test') {
    if (relativePath.includes('__integration__') || relativePath.includes('integration_test')) {
      tags.push('integration-test');
    }
    else if (relativePath.startsWith('e2e/')) {
      tags.push('e2e-test');
    }
    else {
      tags.push('unit-test');
    }
  }
  // Deduplicate
  return [...new Set(tags)];
}
// ============================================================================
// Export Detection
// ============================================================================
function detectExports(content, ext) {
  const exports = [];
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs'].includes(ext)) {
    // TypeScript/JavaScript exports
    const patterns = [
      /export\s+(?:default\s+)?(?:function|const|class|enum|interface|type)\s+(\w+)/g,
      /export\s+\{\s*([^}]+)\s*\}/g,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1]) {
          // For named exports in braces, split by comma
          const names = match[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop().trim());
          exports.push(...names.filter((n) => n && n.length > 0));
        }
      }
    }
  }
  else if (ext === '.go') {
    // Go exports (capitalized identifiers)
    const patterns = [
      /^func\s+(\([^)]+\)\s+)?([A-Z]\w+)/gm,
      /^type\s+([A-Z]\w+)/gm,
      /^var\s+([A-Z]\w+)/gm,
      /^const\s+([A-Z]\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        const name = match[2] || match[1];
        if (name)
          exports.push(name);
      }
    }
  }
  else if (ext === '.py') {
    // Python exports: top-level def, class, async def, and __all__
    const patterns = [
      /^class\s+(\w+)/gm,
      /^def\s+(\w+)/gm,
      /^async\s+def\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        const name = match[1];
        if (name && !name.startsWith('_'))
          exports.push(name);
      }
    }
    // Also check __all__ for explicit exports
    const allMatch = content.match(/__all__\s*=\s*\[([^\]]+)\]/);
    if (allMatch) {
      const names = allMatch[1].match(/["'](\w+)["']/g);
      if (names) {
        exports.push(...names.map((n) => n.replace(/["']/g, '')));
      }
    }
  }
  else if (ext === '.rs') {
    // Rust exports: pub fn, pub struct, pub enum, pub trait, pub type, pub const, pub static
    const patterns = [
      /^pub\s+(?:async\s+)?fn\s+(\w+)/gm,
      /^pub\s+struct\s+(\w+)/gm,
      /^pub\s+enum\s+(\w+)/gm,
      /^pub\s+trait\s+(\w+)/gm,
      /^pub\s+type\s+(\w+)/gm,
      /^pub\s+const\s+(\w+)/gm,
      /^pub\s+static\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1])
          exports.push(match[1]);
      }
    }
  }
  else if (ext === '.java') {
    // Java exports: public class/interface/enum/record
    const patterns = [
      /^public\s+(?:abstract\s+)?class\s+(\w+)/gm,
      /^public\s+interface\s+(\w+)/gm,
      /^public\s+enum\s+(\w+)/gm,
      /^public\s+record\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1])
          exports.push(match[1]);
      }
    }
    // Also detect public methods
    const methodPattern = /^\s+public\s+(?:static\s+)?(?:\w+(?:<[^>]+>)?)\s+(\w+)\s*\(/gm;
    let methodMatch;
    while ((methodMatch = methodPattern.exec(content)) !== null) {
      if (methodMatch[1] && !methodMatch[1].startsWith('get') && !methodMatch[1].startsWith('set')) {
        exports.push(methodMatch[1]);
      }
    }
  }
  else if (['.kt', '.kts'].includes(ext)) {
    // Kotlin exports: class, object, data class, sealed class, interface, enum class, fun
    const patterns = [
      /^(?:public\s+|internal\s+)?(?:data\s+|sealed\s+|abstract\s+|open\s+)?class\s+(\w+)/gm,
      /^(?:public\s+|internal\s+)?object\s+(\w+)/gm,
      /^(?:public\s+|internal\s+)?interface\s+(\w+)/gm,
      /^(?:public\s+|internal\s+)?enum\s+class\s+(\w+)/gm,
      /^(?:public\s+|internal\s+)?fun\s+(\w+)/gm,
      /^(?:public\s+|internal\s+)?typealias\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1] && !match[1].startsWith('_'))
          exports.push(match[1]);
      }
    }
  }
  else if (ext === '.dart') {
    // Dart exports: top-level public class, mixin, extension, enum, typedef, functions
    const patterns = [
      /^class\s+([A-Z]\w+)/gm,
      /^mixin\s+([A-Z]\w+)/gm,
      /^extension\s+([A-Z]\w+)/gm,
      /^enum\s+([A-Z]\w+)/gm,
      /^typedef\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1] && !match[1].startsWith('_'))
          exports.push(match[1]);
      }
    }
    // Top-level public functions (return_type functionName)
    const funcPattern = /^(?:Future|Stream|void|int|double|bool|String|List|Map|Set|dynamic|\w+(?:<[^>]+>)?)\s+([a-z]\w+)\s*[(<]/gm;
    let funcMatch;
    while ((funcMatch = funcPattern.exec(content)) !== null) {
      if (funcMatch[1] && !funcMatch[1].startsWith('_'))
        exports.push(funcMatch[1]);
    }
  }
  else if (ext === '.cs') {
    const patterns = [
      /^public\s+(?:abstract\s+|static\s+|sealed\s+|partial\s+)*class\s+(\w+)/gm,
      /^public\s+interface\s+(\w+)/gm,
      /^public\s+enum\s+(\w+)/gm,
      /^public\s+(?:readonly\s+)?struct\s+(\w+)/gm,
      /^public\s+record\s+(\w+)/gm,
      /^public\s+delegate\s+\w+\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1])
          exports.push(match[1]);
      }
    }
  }
  else if (ext === '.swift') {
    const patterns = [
      /^(?:public\s+|open\s+)?(?:final\s+)?class\s+(\w+)/gm,
      /^(?:public\s+)?struct\s+(\w+)/gm,
      /^(?:public\s+)?enum\s+(\w+)/gm,
      /^(?:public\s+)?protocol\s+(\w+)/gm,
      /^(?:public\s+)?actor\s+(\w+)/gm,
      /^(?:public\s+|open\s+)?func\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1] && !match[1].startsWith('_'))
          exports.push(match[1]);
      }
    }
  }
  else if (ext === '.php') {
    const patterns = [
      /^class\s+(\w+)/gm,
      /^interface\s+(\w+)/gm,
      /^trait\s+(\w+)/gm,
      /^enum\s+(\w+)/gm,
      /^(?:public\s+)?function\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1] && !match[1].startsWith('__'))
          exports.push(match[1]);
      }
    }
  }
  else if (ext === '.rb') {
    const patterns = [
      /^class\s+(\w+)/gm,
      /^module\s+(\w+)/gm,
      /^\s+def\s+self\.(\w+)/gm,
      /^\s+def\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1] && !match[1].startsWith('_'))
          exports.push(match[1]);
      }
    }
  }
  else if (['.cpp', '.cc', '.cxx', '.h', '.hpp', '.hxx', '.c'].includes(ext)) {
    // C++ exports: class, struct, enum, namespace, free functions
    const patterns = [
      /^class\s+(\w+)/gm,
      /^struct\s+(\w+)/gm,
      /^enum\s+(?:class\s+)?(\w+)/gm,
      /^namespace\s+(\w+)/gm,
    ];
    for (const pattern of patterns) {
      let match;
      while ((match = pattern.exec(content)) !== null) {
        if (match[1])
          exports.push(match[1]);
      }
    }
    // Free functions (not indented, return type + name)
    const funcPattern = /^(?:void|int|bool|auto|std::\w+|[\w:]+(?:<[^>]+>)?)\s+(\w+)\s*\(/gm;
    let funcMatch;
    while ((funcMatch = funcPattern.exec(content)) !== null) {
      if (funcMatch[1] && funcMatch[1] !== 'main' && funcMatch[1] !== 'if' && funcMatch[1] !== 'while' && funcMatch[1] !== 'for') {
        exports.push(funcMatch[1]);
      }
    }
  }
  return exports.length > 0 ? [...new Set(exports)].slice(0, 50) : undefined;
}
// ============================================================================
// Summary Generation
// ============================================================================
function generateSummary(relativePath, content, type, exportsList) {
  const basename = path.basename(relativePath);
  const dir = path.dirname(relativePath);
  const ext = path.extname(relativePath);
  // For documentation, use the first heading or first meaningful line
  if (type === 'documentation') {
    const headingMatch = content.match(/^#\s+(.+)/m);
    if (headingMatch) {
      return headingMatch[1].trim();
    }
    const firstLine = content.split('\n').find((l) => l.trim().length > 0);
    if (firstLine)
      return firstLine.trim().substring(0, 150);
  }
  // For config files, describe what they configure
  if (type === 'config') {
    if (basename === 'package.json') {
      try {
        const pkg = JSON.parse(content);
        return `Package configuration for ${pkg.name || 'unknown'} (v${pkg.version || '0.0.0'})`;
      }
      catch {
        return 'Package configuration';
      }
    }
    if (basename.includes('tsconfig'))
      return 'TypeScript compiler configuration';
    if (basename === 'firebase.json')
      return 'Firebase project configuration (emulators, hosting, functions)';
    if (basename === 'Makefile')
      return 'Build automation targets and development workflow commands';
    if (basename === 'pubspec.yaml') {
      const nameMatch = content.match(/^name:\s*(.+)/m);
      return `Dart/Flutter package: ${nameMatch ? nameMatch[1].trim() : 'unknown'}`;
    }
    if (basename === 'analysis_options.yaml')
      return 'Dart analysis and linting configuration';
    if (basename.includes('jest.config'))
      return 'Jest test runner configuration';
    if (basename.includes('next.config'))
      return 'Next.js application configuration';
    if (basename.includes('tailwind.config'))
      return 'Tailwind CSS configuration';
    if (basename.includes('.eslintrc'))
      return 'ESLint linting configuration';
  }
  // For CI/CD, describe the workflow
  if (type === 'ci-cd') {
    const nameMatch = content.match(/^name:\s*(.+)/m);
    if (nameMatch)
      return `GitHub Actions workflow: ${nameMatch[1].trim()}`;
  }
  // For infrastructure
  if (type === 'infrastructure') {
    if (basename.includes('Dockerfile')) {
      const fromMatch = content.match(/^FROM\s+(.+)/m);
      return `Dockerfile${fromMatch ? ` based on ${fromMatch[1].trim().split(' ')[0]}` : ''} for ${dir.split('/')[0] || 'project'}`;
    }
    if (relativePath.endsWith('.tf')) {
      // Extract terraform resource names
      const resources = content.match(/^resource\s+"([^"]+)"\s+"([^"]+)"/gm);
      if (resources && resources.length > 0) {
        return `Terraform: ${resources.slice(0, 3).map((r) => r.replace(/^resource\s+"([^"]+)"\s+"([^"]+)"/, '$1.$2')).join(', ')}${resources.length > 3 ? ` (+${resources.length - 3} more)` : ''}`;
      }
    }
  }
  // For test files
  if (type === 'test') {
    const describeMatch = content.match(/describe\(\s*["'`]([^"'`]+)["'`]/m);
    if (describeMatch)
      return `Tests for ${describeMatch[1]}`;
    const testMatch = content.match(/func\s+Test(\w+)/m);
    if (testMatch)
      return `Go tests including Test${testMatch[1]}`;
    const pytestMatch = content.match(/def\s+(test_\w+)/m);
    if (pytestMatch)
      return `Python tests including ${pytestMatch[1]}`;
    const unittestMatch = content.match(/class\s+(Test\w+)/m);
    if (unittestMatch)
      return `Python tests: ${unittestMatch[1]}`;
    const rustTestMatch = content.match(/fn\s+(test_\w+)/m);
    if (rustTestMatch)
      return `Rust tests including ${rustTestMatch[1]}`;
    const junitMatch = content.match(/@Test[\s\S]*?(?:public\s+)?void\s+(\w+)/m);
    if (junitMatch)
      return `Java/Kotlin tests including ${junitMatch[1]}`;
    const kotlinTestMatch = content.match(/@Test[\s\S]*?fun\s+(\w+)/m);
    if (kotlinTestMatch)
      return `Kotlin tests including ${kotlinTestMatch[1]}`;
    const dartTestMatch = content.match(/(?:test|testWidgets)\(\s*["']([^"']+)["']/m);
    if (dartTestMatch)
      return `Dart tests: ${dartTestMatch[1]}`;
    const dartGroupMatch = content.match(/group\(\s*["']([^"']+)["']/m);
    if (dartGroupMatch)
      return `Tests for ${dartGroupMatch[1]}`;
    const nunitMatch = content.match(/\[Test\][\s\S]*?(?:public\s+)?void\s+(\w+)/m);
    if (nunitMatch)
      return `C# tests including ${nunitMatch[1]}`;
    const xunitMatch = content.match(/\[Fact\][\s\S]*?(?:public\s+)?void\s+(\w+)/m);
    if (xunitMatch)
      return `C# tests including ${xunitMatch[1]}`;
    const xcTestMatch = content.match(/func\s+(test\w+)/m);
    if (xcTestMatch && ext === '.swift')
      return `Swift tests including ${xcTestMatch[1]}`;
    const phpunitMatch = content.match(/function\s+(test\w+)/m);
    if (phpunitMatch && ext === '.php')
      return `PHP tests including ${phpunitMatch[1]}`;
    const rspecMatch = content.match(/describe\s+(\w+)/m);
    if (rspecMatch && ext === '.rb')
      return `RSpec tests for ${rspecMatch[1]}`;
    const minitestMatch = content.match(/class\s+(\w+Test)\s+</m);
    if (minitestMatch && ext === '.rb')
      return `Minitest: ${minitestMatch[1]}`;
    const gtestMatch = content.match(/TEST(?:_F)?\(\s*(\w+)/m);
    if (gtestMatch)
      return `C++ tests: ${gtestMatch[1]}`;
  }
  // For source files, try to extract a meaningful summary from comments or structure
  if (type === 'source') {
    // Type definition files: prioritize listing types over comments
    if (basename.endsWith('.types.ts')) {
      const interfaces = content.match(/export\s+interface\s+(\w+)/g);
      const enums = content.match(/export\s+enum\s+(\w+)/g);
      const types = [
        ...(interfaces || []).map((m) => m.replace('export interface ', '')),
        ...(enums || []).map((m) => m.replace('export enum ', '')),
      ];
      if (types.length > 0) {
        const preview = types.slice(0, 5).join(', ');
        const suffix = types.length > 5 ? ` (+${types.length - 5} more)` : '';
        return `Type definitions: ${preview}${suffix}`;
      }
    }
    // Check for a top-level file description comment (first comment in file)
    // Only match comments in the first 500 chars to avoid mid-file JSDoc
    const topContent = content.substring(0, 500);
    // Python docstrings (triple-quoted at the top of the file)
    const pyDocstring = topContent.match(/^(?:"""|''')([\s\S]*?)(?:"""|''')/);
    if (pyDocstring) {
      const firstLine = pyDocstring[1].trim().split('\n')[0];
      if (firstLine.length > 10)
        return firstLine;
    }
    // Rust doc comments (//! or /// at the top)
    const rustModDoc = topContent.match(/^\/\/!\s*(.{10,})/m);
    if (rustModDoc)
      return rustModDoc[1].trim();
    const rustItemDoc = topContent.match(/^\/\/\/\s*(.{10,})/m);
    if (rustItemDoc)
      return rustItemDoc[1].trim();
    // Dart doc comments (/// at the top)
    const dartDoc = topContent.match(/^\/\/\/\s*(.{10,})/m);
    if (dartDoc)
      return dartDoc[1].trim();
    // JSDoc: /** ... */ at the top
    const topDocComment = topContent.match(/^(?:\s*\/\/[^\n]*\n)*\s*\/\*\*\s*\n\s*\*\s*(.+)/m);
    if (topDocComment) {
      const line = topDocComment[1].trim().replace(/\*\/$/, '').trim();
      if (line.length > 10)
        return line;
    }
    // Single-line comment block at top of file
    const topComment = topContent.match(/^\/\/\s*(.{10,})/m);
    if (topComment && !topComment[1].startsWith('go:build')) {
      return topComment[1].trim();
    }
    // Go package comment
    const goPackageComment = content.match(/\/\/\s*Package\s+\w+\s+(.+)/m);
    if (goPackageComment)
      return goPackageComment[1].trim();
    // Describe based on exports
    if (exportsList && exportsList.length > 0) {
      const preview = exportsList.slice(0, 5).join(', ');
      const suffix = exportsList.length > 5 ? ` (+${exportsList.length - 5} more)` : '';
      return `Exports: ${preview}${suffix}`;
    }
    // Fallback to file location description
    return `${basename} in ${dir}`;
  }
  return `${basename} in ${dir}`;
}
function fallbackSummary(relativePath) {
  return `${path.basename(relativePath)} in ${path.dirname(relativePath)}`;
}
// ============================================================================
// Main Analyzer
// ============================================================================
export function analyzeFile(file) {
  let content = '';
  try {
    // Read up to 100KB to avoid memory issues with large files
    const fd = fs.openSync(file.absolutePath, 'r');
    const buffer = Buffer.alloc(Math.min(file.size, 100 * 1024));
    fs.readSync(fd, buffer, 0, buffer.length, 0);
    fs.closeSync(fd);
    content = buffer.toString('utf-8');
  }
  catch {
    content = '';
  }
  const type = detectType(file.relativePath, file.extension);
  const language = EXTENSION_TO_LANGUAGE[file.extension];
  const layer = detectLayer(file.relativePath, content);
  const domain = detectDomain(file.relativePath, content);
  const exports = detectExports(content, file.extension);
  const tags = inferTags(file.relativePath, content, type, layer, domain);
  const summary = generateSummary(file.relativePath, content, type, exports);
  return {
    type,
    tags,
    summary,
    // True when nothing in the file said what it does and the summary is
    // only "<name> in <dir>": callers upload that as no summary (T:5012).
    summaryIsFallback: summary === fallbackSummary(file.relativePath),
    language,
    layer,
    domain,
    exports,
  };
}
