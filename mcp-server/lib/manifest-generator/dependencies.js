/**
 * Dependency detection for the context manifest: resolves each file's imports
 * (TypeScript/JavaScript, Go, JVM, Rust, Ruby, C/C++, C#, Swift, PHP, Dart,
 * Python) to repo-relative paths. Ported from
 * scripts/context-manifest/dependencies.ts (T:5012).
 */
import * as fs from 'fs';
import * as path from 'path';
/**
 * Detects cross-file dependencies by parsing import/require statements.
 * Returns a map from relative file path to an array of dependency relative paths.
 */
export function buildDependencyMap(files, projectRoot) {
  const depMap = new Map();
  const fileSet = new Set(files.map((f) => f.relativePath));
  // Build Go package index: Map<packageDir, files[]> for O(1) lookup
  const goPackageIndex = new Map();
  for (const f of fileSet) {
    if (f.endsWith('.go')) {
      const pkgDir = path.dirname(f);
      const existing = goPackageIndex.get(pkgDir);
      if (existing) {
        existing.push(f);
      }
      else {
        goPackageIndex.set(pkgDir, [f]);
      }
    }
  }
  // Build Python package index: Map<packageDir, files[]> for O(1) lookup
  const pyPackageIndex = new Map();
  for (const f of fileSet) {
    if (f.endsWith('.py')) {
      const pkgDir = path.dirname(f);
      const existing = pyPackageIndex.get(pkgDir);
      if (existing) {
        existing.push(f);
      }
      else {
        pyPackageIndex.set(pkgDir, [f]);
      }
    }
  }
  // Build Rust module index: Map<dirPath, files[]> for crate resolution
  const rustModuleIndex = new Map();
  for (const f of fileSet) {
    if (f.endsWith('.rs')) {
      const dir = path.dirname(f);
      const existing = rustModuleIndex.get(dir);
      if (existing) {
        existing.push(f);
      }
      else {
        rustModuleIndex.set(dir, [f]);
      }
    }
  }
  // Build Java/Kotlin package index: Map<packageName, files[]>
  // Parse each .java/.kt file for its package declaration
  const jvmPackageIndex = new Map();
  for (const f of fileSet) {
    if (f.endsWith('.java') || f.endsWith('.kt') || f.endsWith('.kts')) {
      try {
        const fileContent = fs.readFileSync(path.join(projectRoot, f), 'utf-8').substring(0, 2000);
        const pkgMatch = fileContent.match(/^package\s+([\w.]+)/m);
        if (pkgMatch) {
          const pkg = pkgMatch[1];
          const existing = jvmPackageIndex.get(pkg);
          if (existing) {
            existing.push(f);
          }
          else {
            jvmPackageIndex.set(pkg, [f]);
          }
        }
      }
      catch { /* skip unreadable */ }
    }
  }
  // Build C# namespace index: Map<namespace, files[]>
  const csNamespaceIndex = new Map();
  for (const f of fileSet) {
    if (f.endsWith('.cs')) {
      try {
        const fileContent = fs.readFileSync(path.join(projectRoot, f), 'utf-8').substring(0, 3000);
        // File-scoped: namespace Foo.Bar;
        // Block-scoped: namespace Foo.Bar { ... }
        const nsMatch = fileContent.match(/^namespace\s+([\w.]+)/m);
        if (nsMatch) {
          const ns = nsMatch[1];
          const existing = csNamespaceIndex.get(ns);
          if (existing)
            existing.push(f);
          else
            csNamespaceIndex.set(ns, [f]);
        }
      }
      catch { /* skip */ }
    }
  }
  // Build PHP namespace index: Map<namespace, files[]>
  const phpNamespaceIndex = new Map();
  for (const f of fileSet) {
    if (f.endsWith('.php')) {
      try {
        const fileContent = fs.readFileSync(path.join(projectRoot, f), 'utf-8').substring(0, 2000);
        const nsMatch = fileContent.match(/^namespace\s+([\w\\]+)/m);
        if (nsMatch) {
          const ns = nsMatch[1];
          const existing = phpNamespaceIndex.get(ns);
          if (existing)
            existing.push(f);
          else
            phpNamespaceIndex.set(ns, [f]);
        }
      }
      catch { /* skip */ }
    }
  }
  for (const file of files) {
    const deps = detectDependencies(file, projectRoot, fileSet, goPackageIndex, pyPackageIndex, rustModuleIndex, jvmPackageIndex, csNamespaceIndex, phpNamespaceIndex);
    depMap.set(file.relativePath, deps);
  }
  return depMap;
}
function detectDependencies(file, projectRoot, fileSet, goPackageIndex, pyPackageIndex, rustModuleIndex, jvmPackageIndex, csNamespaceIndex, phpNamespaceIndex) {
  let content;
  try {
    content = fs.readFileSync(file.absolutePath, 'utf-8');
  }
  catch {
    return [];
  }
  const deps = [];
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs'].includes(file.extension)) {
    deps.push(...detectTsImports(content, file.relativePath, projectRoot, fileSet));
  }
  else if (file.extension === '.go') {
    deps.push(...detectGoImports(content, file.relativePath, projectRoot, goPackageIndex));
  }
  else if (file.extension === '.py') {
    deps.push(...detectPythonImports(content, file.relativePath, projectRoot, fileSet, pyPackageIndex));
  }
  else if (file.extension === '.rs') {
    deps.push(...detectRustImports(content, file.relativePath, projectRoot, fileSet, rustModuleIndex));
  }
  else if (['.java', '.kt', '.kts'].includes(file.extension)) {
    deps.push(...detectJvmImports(content, file.relativePath, fileSet, jvmPackageIndex));
  }
  else if (file.extension === '.dart') {
    deps.push(...detectDartImports(content, file.relativePath, projectRoot, fileSet));
  }
  else if (file.extension === '.cs') {
    deps.push(...detectCSharpImports(content, file.relativePath, fileSet, csNamespaceIndex));
  }
  else if (file.extension === '.swift') {
    deps.push(...detectSwiftImports(content, file.relativePath, projectRoot, fileSet));
  }
  else if (file.extension === '.php') {
    deps.push(...detectPhpImports(content, file.relativePath, fileSet, phpNamespaceIndex));
  }
  else if (file.extension === '.rb') {
    deps.push(...detectRubyImports(content, file.relativePath, projectRoot, fileSet));
  }
  else if (['.cpp', '.cc', '.cxx', '.h', '.hpp', '.hxx', '.c'].includes(file.extension)) {
    deps.push(...detectCppImports(content, file.relativePath, fileSet));
  }
  // Map test files to their source files
  const testSource = detectTestSource(file.relativePath, fileSet);
  if (testSource)
    deps.push(testSource);
  return [...new Set(deps)];
}
// ============================================================================
// TypeScript/JavaScript Import Detection
// ============================================================================
function detectTsImports(content, filePath, projectRoot, fileSet) {
  const deps = [];
  const fileDir = path.dirname(filePath);
  // Match import statements: import ... from "..."
  // Match require statements: require("...")
  const importPatterns = [
    /from\s+["']([^"']+)["']/g,
    /require\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of importPatterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      const importPath = match[1];
      // Skip node_modules imports (non-relative, non-alias)
      if (!importPath.startsWith('.') && !importPath.startsWith('@/') && !importPath.startsWith('@ezmodo/')) {
        continue;
      }
      const resolved = resolveImportPath(importPath, fileDir, projectRoot, fileSet);
      if (resolved)
        deps.push(resolved);
    }
  }
  return deps;
}
function resolveImportPath(importPath, fileDir, projectRoot, fileSet) {
  // Handle @ezmodo/types imports
  if (importPath.startsWith('@ezmodo/types')) {
    // Map to packages/types/src/index.ts or specific subpath
    const subpath = importPath.replace('@ezmodo/types', '');
    if (!subpath || subpath === '/') {
      return findInFileSet('packages/types/src/index.ts', fileSet);
    }
    return findWithExtensions(`packages/types/src${subpath}`, fileSet);
  }
  // Handle @/ alias (common in Next.js — maps to web/src/)
  if (importPath.startsWith('@/')) {
    const aliasPath = importPath.replace('@/', '');
    // Determine workspace from the importing file
    let srcBase = 'web/src';
    if (fileDir.startsWith('functions/'))
      srcBase = 'functions/src';
    else if (fileDir.startsWith('cli/'))
      srcBase = 'cli/src';
    return findWithExtensions(`${srcBase}/${aliasPath}`, fileSet);
  }
  // Handle relative imports
  if (importPath.startsWith('.')) {
    const resolved = path.normalize(path.join(fileDir, importPath));
    return findWithExtensions(resolved, fileSet);
  }
  return null;
}
function findWithExtensions(basePath, fileSet) {
  // Try exact match first
  if (fileSet.has(basePath))
    return basePath;
    // Try with extensions
  const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];
  for (const ext of extensions) {
    if (fileSet.has(basePath + ext))
      return basePath + ext;
  }
  // Try with /index
  for (const ext of extensions) {
    if (fileSet.has(`${basePath}/index${ext}`))
      return `${basePath}/index${ext}`;
  }
  return null;
}
function findInFileSet(exactPath, fileSet) {
  return fileSet.has(exactPath) ? exactPath : null;
}
// ============================================================================
// Go Import Detection
// ============================================================================
/** Cache for go.mod parsing: maps directory containing go.mod → { modulePath, moduleDir } */
const goModuleCache = new Map();
/**
 * Finds and parses the go.mod file for a given Go source file.
 * Walks up from the file's directory to find go.mod, then extracts the module path.
 * Returns the module path and the directory of go.mod relative to projectRoot.
 */
function resolveGoModule(filePath, projectRoot) {
  // Walk up from the file's directory to find go.mod
  let dir = path.dirname(path.join(projectRoot, filePath));
  const root = path.resolve(projectRoot);
  while (dir.startsWith(root)) {
    if (goModuleCache.has(dir)) {
      return goModuleCache.get(dir);
    }
    const goModPath = path.join(dir, 'go.mod');
    if (fs.existsSync(goModPath)) {
      try {
        const goModContent = fs.readFileSync(goModPath, 'utf-8');
        const moduleMatch = goModContent.match(/^module\s+(\S+)/m);
        if (moduleMatch) {
          const modulePath = moduleMatch[1];
          // moduleDir is the directory of go.mod relative to projectRoot
          const moduleDir = path.relative(root, dir);
          const result = { modulePath, moduleDir: moduleDir ? moduleDir + '/' : '' };
          goModuleCache.set(dir, result);
          return result;
        }
      }
      catch {
        // Can't read go.mod, skip
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir)
      break;
    dir = parent;
  }
  return null;
}
function detectGoImports(content, filePath, projectRoot, goPackageIndex) {
  const goModule = resolveGoModule(filePath, projectRoot);
  if (!goModule)
    return [];
  const { modulePath, moduleDir } = goModule;
  const isTestFile = filePath.endsWith('_test.go');
  // Collect all import paths from both block and single-line imports
  const importPaths = [];
  // Match import (...) blocks
  const blockPattern = /import\s*\(([\s\S]*?)\)/gm;
  let blockMatch;
  while ((blockMatch = blockPattern.exec(content)) !== null) {
    const lines = blockMatch[1].split('\n');
    for (const line of lines) {
      const m = line.match(/["']([^"']+)["']/);
      if (m)
        importPaths.push(m[1]);
    }
  }
  // Match single-line imports: import "path"
  const singlePattern = /import\s+["']([^"']+)["']/g;
  let singleMatch;
  while ((singleMatch = singlePattern.exec(content)) !== null) {
    importPaths.push(singleMatch[1]);
  }
  const deps = [];
  const modulePrefix = modulePath + '/';
  for (const importPath of importPaths) {
    // Only resolve internal project imports
    if (!importPath.startsWith(modulePrefix))
      continue;
    // Strip module path prefix and prepend moduleDir
    // e.g., "github.com/EasyModeOnly/ezmodo-api/internal/core/graph"
    //   → strip "github.com/EasyModeOnly/ezmodo-api/" → "internal/core/graph"
    //   → prepend "api/" → "api/internal/core/graph"
    const relativePkg = importPath.slice(modulePrefix.length);
    const pkgDir = moduleDir + relativePkg;
    // O(1) lookup in the package index
    const pkgFiles = goPackageIndex.get(pkgDir);
    if (pkgFiles) {
      for (const f of pkgFiles) {
        // Non-test files should NOT depend on test files
        if (!isTestFile && f.endsWith('_test.go'))
          continue;
        deps.push(f);
      }
    }
  }
  return deps;
}
// ============================================================================
// Java/Kotlin Import Detection
// ============================================================================
/** Common Java/Kotlin stdlib and platform packages to skip */
const JVM_STDLIB_PREFIXES = [
  'java.', 'javax.', 'jakarta.',
  'kotlin.', 'kotlinx.',
  'android.', 'androidx.',
  'org.junit', 'org.testng', 'org.mockito', 'org.assertj',
  'org.slf4j', 'org.apache.logging',
  'com.google.common', // Guava
  'io.reactivex',
  'org.jetbrains.annotations',
];
function isJvmStdlib(importPath) {
  return JVM_STDLIB_PREFIXES.some(prefix => importPath.startsWith(prefix));
}
function detectJvmImports(content, filePath, fileSet, jvmPackageIndex) {
  const deps = [];
  const isTestFile = filePath.includes('src/test/') ||
        filePath.includes('Test.java') ||
        filePath.includes('Test.kt');
    // Match: import com.example.package.ClassName
    // Match: import com.example.package.*
    // Match: import static com.example.package.ClassName.method
  const importPattern = /^import\s+(?:static\s+)?([\w.]+(?:\.\*)?)/gm;
  let match;
  while ((match = importPattern.exec(content)) !== null) {
    let importPath = match[1];
    // Skip stdlib/platform imports
    if (isJvmStdlib(importPath))
      continue;
    // Remove wildcard suffix for package lookup
    const isWildcard = importPath.endsWith('.*');
    if (isWildcard) {
      importPath = importPath.slice(0, -2);
    }
    // For non-wildcard: the last segment is typically a class name
    // The package is everything before the last segment
    if (!isWildcard) {
      const lastDot = importPath.lastIndexOf('.');
      if (lastDot > 0) {
        const packageName = importPath.substring(0, lastDot);
        const className = importPath.substring(lastDot + 1);
        // Try exact package match
        const pkgFiles = jvmPackageIndex.get(packageName);
        if (pkgFiles) {
          // Find the file containing this class
          const classFile = pkgFiles.find(f => {
            const base = path.basename(f, path.extname(f));
            return base === className;
          });
          if (classFile) {
            if (!isTestFile || !classFile.includes('src/test/')) {
              deps.push(classFile);
            }
            continue;
          }
          // Kotlin: class name might not match filename — add all files in package
          for (const f of pkgFiles) {
            if (!isTestFile || !f.includes('src/test/')) {
              deps.push(f);
            }
          }
          continue;
        }
        // Also try treating the full path as a package (for inner classes, etc.)
        const fullPkgFiles = jvmPackageIndex.get(importPath);
        if (fullPkgFiles) {
          for (const f of fullPkgFiles) {
            if (!isTestFile || !f.includes('src/test/')) {
              deps.push(f);
            }
          }
          continue;
        }
      }
    }
    else {
      // Wildcard import: add all files in the package
      const pkgFiles = jvmPackageIndex.get(importPath);
      if (pkgFiles) {
        for (const f of pkgFiles) {
          if (!isTestFile || !f.includes('src/test/')) {
            deps.push(f);
          }
        }
      }
    }
  }
  return deps;
}
// ============================================================================
// Rust Import Detection
// ============================================================================
/** Cache for Cargo.toml workspace member paths */
const cargoWorkspaceCache = new Map();
/**
 * Parse Cargo.toml to discover workspace members and their paths. Unused, as
 * it was in the TypeScript original; kept for the Rust workspace resolver.
 */
function _parseCargoWorkspace(projectRoot) {
  const cacheKey = projectRoot;
  if (cargoWorkspaceCache.has(cacheKey))
    return cargoWorkspaceCache.get(cacheKey);
  const results = [];
  // Check root Cargo.toml for workspace members
  const rootCargoPath = path.join(projectRoot, 'Cargo.toml');
  if (fs.existsSync(rootCargoPath)) {
    try {
      const content = fs.readFileSync(rootCargoPath, 'utf-8');
      // Extract workspace members: members = ["crate1", "crates/*"]
      const membersMatch = content.match(/members\s*=\s*\[([\s\S]*?)\]/);
      if (membersMatch) {
        const memberPaths = membersMatch[1].match(/"([^"]+)"/g)?.map(m => m.replace(/"/g, '')) || [];
        for (const memberGlob of memberPaths) {
          // Handle glob patterns like "crates/*"
          if (memberGlob.includes('*')) {
            const baseDir = path.join(projectRoot, memberGlob.replace('/*', ''));
            if (fs.existsSync(baseDir)) {
              try {
                const entries = fs.readdirSync(baseDir, { withFileTypes: true });
                for (const entry of entries) {
                  if (entry.isDirectory()) {
                    const crateDir = path.relative(projectRoot, path.join(baseDir, entry.name));
                    const crateName = parseCrateName(path.join(baseDir, entry.name)) || entry.name;
                    results.push({ crateName, crateDir });
                  }
                }
              }
              catch { /* skip unreadable dirs */ }
            }
          }
          else {
            const crateDir = memberGlob;
            const absDir = path.join(projectRoot, crateDir);
            const crateName = parseCrateName(absDir) || path.basename(crateDir);
            results.push({ crateName, crateDir });
          }
        }
      }
      // Single crate (no workspace)
      if (results.length === 0) {
        const name = parseCrateName(projectRoot) || path.basename(projectRoot);
        results.push({ crateName: name, crateDir: '' });
      }
    }
    catch { /* skip */ }
  }
  cargoWorkspaceCache.set(cacheKey, results);
  return results;
}
function parseCrateName(crateDir) {
  const cargoPath = path.join(crateDir, 'Cargo.toml');
  if (!fs.existsSync(cargoPath))
    return null;
  try {
    const content = fs.readFileSync(cargoPath, 'utf-8');
    const nameMatch = content.match(/^\s*name\s*=\s*"([^"]+)"/m);
    return nameMatch ? nameMatch[1] : null;
  }
  catch {
    return null;
  }
}
function detectRustImports(content, filePath, projectRoot, fileSet, rustModuleIndex) {
  const deps = [];
  const isTestFile = filePath.includes('/tests/') || filePath.endsWith('_test.rs') || content.includes('#[cfg(test)]');
  // Parse use statements: use crate::module::item, use super::item, use self::item
  const usePattern = /^use\s+((?:crate|super|self)(?:::\w+)+)/gm;
  let match;
  while ((match = usePattern.exec(content)) !== null) {
    const usePath = match[1];
    const resolved = resolveRustUsePath(usePath, filePath, fileSet, rustModuleIndex);
    if (resolved) {
      for (const r of resolved) {
        if (!isTestFile && (r.includes('/tests/') || r.endsWith('_test.rs')))
          continue;
        deps.push(r);
      }
    }
  }
  // Parse mod declarations: mod foo; (without body = external module file)
  const modPattern = /^(?:pub\s+)?mod\s+(\w+)\s*;/gm;
  let modMatch;
  while ((modMatch = modPattern.exec(content)) !== null) {
    const modName = modMatch[1];
    const resolved = resolveRustMod(modName, filePath, fileSet);
    if (resolved) {
      if (!isTestFile && (resolved.includes('/tests/') || resolved.endsWith('_test.rs')))
        continue;
      deps.push(resolved);
    }
  }
  return deps;
}
function resolveRustUsePath(usePath, filePath, fileSet, rustModuleIndex) {
  const parts = usePath.split('::');
  const fileDir = path.dirname(filePath);
  let baseDir;
  if (parts[0] === 'crate') {
    // crate:: refers to the crate root — find the nearest src/ or lib.rs
    baseDir = findCrateRoot(filePath);
    parts.shift(); // remove "crate"
  }
  else if (parts[0] === 'super') {
    // super:: goes up one module
    baseDir = path.dirname(fileDir);
    parts.shift();
    // Handle multiple super::super::
    while (parts[0] === 'super') {
      baseDir = path.dirname(baseDir);
      parts.shift();
    }
  }
  else if (parts[0] === 'self') {
    baseDir = fileDir;
    parts.shift();
  }
  else {
    return null;
  }
  // Walk the module path
  for (let i = 0; i < parts.length; i++) {
    const segment = parts[i];
    const isLast = i === parts.length - 1;
    if (isLast) {
      // Try as a file: segment.rs
      const asFile = path.join(baseDir, segment + '.rs');
      if (fileSet.has(asFile))
        return [asFile];
      // Try as a directory module: segment/mod.rs
      const asMod = path.join(baseDir, segment, 'mod.rs');
      if (fileSet.has(asMod))
        return [asMod];
      // Could be an item within the current module file — return the module file itself
      const modFile = path.join(baseDir, 'mod.rs');
      if (fileSet.has(modFile))
        return [modFile];
      const libFile = path.join(baseDir, 'lib.rs');
      if (fileSet.has(libFile))
        return [libFile];
      // Try all files in the directory (the item might be in any file)
      const dirFiles = rustModuleIndex.get(baseDir);
      if (dirFiles)
        return dirFiles;
    }
    else {
      // Intermediate segment — descend into directory
      const nextDir = path.join(baseDir, segment);
      // Check if it's a file-based module (segment.rs) or dir-based (segment/)
      if (fileSet.has(path.join(baseDir, segment + '.rs'))) {
        // File-based module — remaining parts are items within it
        return [path.join(baseDir, segment + '.rs')];
      }
      baseDir = nextDir;
    }
  }
  return null;
}
function findCrateRoot(filePath) {
  // Walk up to find src/ directory or a directory containing lib.rs/main.rs
  let dir = path.dirname(filePath);
  while (dir && dir !== '.') {
    const base = path.basename(dir);
    if (base === 'src')
      return dir;
    const parent = path.dirname(dir);
    if (parent === dir)
      break;
    dir = parent;
  }
  return path.dirname(filePath);
}
function resolveRustMod(modName, filePath, fileSet) {
  const fileDir = path.dirname(filePath);
  const fileName = path.basename(filePath, '.rs');
  // If the current file is mod.rs or lib.rs or main.rs, look for sibling files
  if (fileName === 'mod' || fileName === 'lib' || fileName === 'main') {
    // mod foo; → foo.rs or foo/mod.rs in the same directory
    const asFile = path.join(fileDir, modName + '.rs');
    if (fileSet.has(asFile))
      return asFile;
    const asMod = path.join(fileDir, modName, 'mod.rs');
    if (fileSet.has(asMod))
      return asMod;
  }
  else {
    // Regular file (e.g., bar.rs with "mod baz;") → bar/baz.rs or bar/baz/mod.rs
    const subDir = path.join(fileDir, fileName);
    const asFile = path.join(subDir, modName + '.rs');
    if (fileSet.has(asFile))
      return asFile;
    const asMod = path.join(subDir, modName, 'mod.rs');
    if (fileSet.has(asMod))
      return asMod;
  }
  return null;
}
// ============================================================================
// Ruby Import Detection
// ============================================================================
function detectRubyImports(content, filePath, projectRoot, fileSet) {
  const deps = [];
  const fileDir = path.dirname(filePath);
  // require_relative './path' — direct file resolution
  const requireRelativePattern = /^require_relative\s+['"]([^'"]+)['"]/gm;
  let match;
  while ((match = requireRelativePattern.exec(content)) !== null) {
    let reqPath = match[1];
    if (!reqPath.endsWith('.rb'))
      reqPath += '.rb';
    const resolved = path.normalize(path.join(fileDir, reqPath));
    if (fileSet.has(resolved))
      deps.push(resolved);
  }
  // require 'app/models/user' — try to resolve as project-relative
  const requirePattern = /^require\s+['"]([^'"]+)['"]/gm;
  let reqMatch;
  while ((reqMatch = requirePattern.exec(content)) !== null) {
    let reqPath = reqMatch[1];
    // Skip gems and stdlib
    if (!reqPath.includes('/') && !reqPath.startsWith('app/') && !reqPath.startsWith('lib/'))
      continue;
    if (!reqPath.endsWith('.rb'))
      reqPath += '.rb';
    if (fileSet.has(reqPath))
      deps.push(reqPath);
  }
  // Rails autoload: infer from class/module constant usage
  // This is best-effort — we detect class names and try to map to Rails conventions
  // e.g., User → app/models/user.rb, Api::V1::UsersController → app/controllers/api/v1/users_controller.rb
  return deps;
}
// ============================================================================
// C++ Import Detection
// ============================================================================
function detectCppImports(content, filePath, fileSet) {
  const deps = [];
  const fileDir = path.dirname(filePath);
  // #include "relative/path.h" — project-local includes
  const includePattern = /^#include\s+"([^"]+)"/gm;
  let match;
  while ((match = includePattern.exec(content)) !== null) {
    const includePath = match[1];
    // Try relative to current file directory
    const resolved = path.normalize(path.join(fileDir, includePath));
    if (fileSet.has(resolved)) {
      deps.push(resolved);
      continue;
    }
    // Try as project-root-relative
    if (fileSet.has(includePath)) {
      deps.push(includePath);
      continue;
    }
    // Try common include directories: src/, include/
    for (const prefix of ['src/', 'include/', 'lib/']) {
      if (fileSet.has(prefix + includePath)) {
        deps.push(prefix + includePath);
        break;
      }
    }
  }
  // Auto-link header ↔ implementation pairs
  const ext = path.extname(filePath);
  const headerExts = ['.h', '.hpp', '.hxx'];
  const sourceExts = ['.cpp', '.cc', '.cxx', '.c'];
  if (headerExts.includes(ext)) {
    // Header → find matching implementation
    for (const srcExt of sourceExts) {
      const implPath = filePath.replace(ext, srcExt);
      if (fileSet.has(implPath))
        deps.push(implPath);
      // Also check src/ directory
      const srcImplPath = implPath.replace('include/', 'src/');
      if (fileSet.has(srcImplPath))
        deps.push(srcImplPath);
    }
  }
  else if (sourceExts.includes(ext)) {
    // Implementation → find matching header
    for (const hdrExt of headerExts) {
      const hdrPath = filePath.replace(ext, hdrExt);
      if (fileSet.has(hdrPath))
        deps.push(hdrPath);
      // Also check include/ directory
      const inclHdrPath = hdrPath.replace('src/', 'include/');
      if (fileSet.has(inclHdrPath))
        deps.push(inclHdrPath);
    }
  }
  return [...new Set(deps)];
}
// ============================================================================
// C# Import Detection
// ============================================================================
const CS_STDLIB_PREFIXES = [
  'System', 'Microsoft', 'Xunit', 'NUnit', 'Moq',
  'Newtonsoft', 'FluentAssertions', 'AutoMapper',
];
function detectCSharpImports(content, filePath, fileSet, csNamespaceIndex) {
  const deps = [];
  const isTestFile = filePath.includes('Tests/') || filePath.includes('Test.cs');
  // Match: using Namespace.SubNamespace;
  // Match: using static Namespace.ClassName;
  // Match: global using Namespace;
  const usingPattern = /^(?:global\s+)?using\s+(?:static\s+)?([\w.]+)\s*;/gm;
  let match;
  while ((match = usingPattern.exec(content)) !== null) {
    const ns = match[1];
    // Skip stdlib
    if (CS_STDLIB_PREFIXES.some(p => ns.startsWith(p)))
      continue;
    // Try exact namespace match
    const nsFiles = csNamespaceIndex.get(ns);
    if (nsFiles) {
      for (const f of nsFiles) {
        if (!isTestFile || !f.includes('Tests/'))
          deps.push(f);
      }
      continue;
    }
    // Try parent namespace (the last segment might be a class name)
    const lastDot = ns.lastIndexOf('.');
    if (lastDot > 0) {
      const parentNs = ns.substring(0, lastDot);
      const parentFiles = csNamespaceIndex.get(parentNs);
      if (parentFiles) {
        for (const f of parentFiles) {
          if (!isTestFile || !f.includes('Tests/'))
            deps.push(f);
        }
      }
    }
  }
  return deps;
}
// ============================================================================
// Swift Import Detection
// ============================================================================
function detectSwiftImports(content, filePath, projectRoot, fileSet) {
  const deps = [];
  const SWIFT_SYSTEM_MODULES = new Set([
    'Foundation', 'UIKit', 'SwiftUI', 'Combine', 'CoreData',
    'CoreGraphics', 'CoreLocation', 'MapKit', 'AVFoundation',
    'XCTest', 'os', 'Darwin', 'Dispatch', 'ObjectiveC',
  ]);
    // Match: import ModuleName
  const importPattern = /^import\s+(\w+)/gm;
  let match;
  while ((match = importPattern.exec(content)) !== null) {
    const moduleName = match[1];
    if (SWIFT_SYSTEM_MODULES.has(moduleName))
      continue;
    // Try to find a Swift Package Manager target
    // Look for Sources/ModuleName/ directory
    for (const f of fileSet) {
      if (f.includes(`Sources/${moduleName}/`) && f.endsWith('.swift')) {
        deps.push(f);
      }
    }
    // Also check for module directories directly
    for (const f of fileSet) {
      if (f.includes(`/${moduleName}/`) && f.endsWith('.swift') && !f.includes('/Tests/')) {
        deps.push(f);
      }
    }
  }
  return [...new Set(deps)];
}
// ============================================================================
// PHP Import Detection
// ============================================================================
const PHP_STDLIB_PREFIXES = [
  'Psr\\', 'Symfony\\Component\\', 'Illuminate\\',
  'Doctrine\\', 'PHPUnit\\', 'Monolog\\',
  'GuzzleHttp\\', 'Carbon\\',
];
function detectPhpImports(content, filePath, fileSet, phpNamespaceIndex) {
  const deps = [];
  const isTestFile = filePath.includes('tests/') || filePath.includes('Test.php');
  // Match: use Namespace\ClassName;
  // Match: use Namespace\ClassName as Alias;
  // Match: use function Namespace\functionName;
  // Match: use const Namespace\CONSTANT;
  const usePattern = /^use\s+(?:function\s+|const\s+)?([\w\\]+)/gm;
  let match;
  while ((match = usePattern.exec(content)) !== null) {
    const fullPath = match[1];
    // Skip stdlib/framework
    if (PHP_STDLIB_PREFIXES.some(p => fullPath.startsWith(p)))
      continue;
    // The last segment is typically a class name, everything before is the namespace
    const parts = fullPath.split('\\');
    if (parts.length < 2)
      continue;
    const className = parts[parts.length - 1];
    const ns = parts.slice(0, -1).join('\\');
    // Try namespace match
    const nsFiles = phpNamespaceIndex.get(ns);
    if (nsFiles) {
      const classFile = nsFiles.find(f => {
        const base = path.basename(f, '.php');
        return base === className;
      });
      if (classFile) {
        if (!isTestFile || !classFile.includes('tests/'))
          deps.push(classFile);
        continue;
      }
      // Add all files in namespace as fallback
      for (const f of nsFiles) {
        if (!isTestFile || !f.includes('tests/'))
          deps.push(f);
      }
      continue;
    }
    // Try full namespace (class might be in a sub-namespace)
    const fullNs = fullPath.replace(/\\/g, '\\');
    const fullNsFiles = phpNamespaceIndex.get(fullNs);
    if (fullNsFiles) {
      for (const f of fullNsFiles) {
        if (!isTestFile || !f.includes('tests/'))
          deps.push(f);
      }
    }
  }
  // Also handle require/require_once/include/include_once for direct file refs
  const requirePattern = /^(?:require|require_once|include|include_once)\s+(?:__DIR__\s*\.\s*)?['"]([^'"]+)['"]/gm;
  let reqMatch;
  while ((reqMatch = requirePattern.exec(content)) !== null) {
    const reqPath = reqMatch[1];
    if (reqPath.startsWith('/') || reqPath.includes('vendor/'))
      continue;
    const resolved = path.normalize(path.join(path.dirname(filePath), reqPath));
    if (fileSet.has(resolved))
      deps.push(resolved);
  }
  return deps;
}
// ============================================================================
// Dart Import Detection
// ============================================================================
function detectDartImports(content, filePath, projectRoot, fileSet) {
  const deps = [];
  const fileDir = path.dirname(filePath);
  // Match: import 'relative/path.dart'
  // Match: import 'package:foo/bar.dart'
  // Match: export 'file.dart'
  // Match: part 'file.g.dart'
  const importPattern = /^(?:import|export|part)\s+['"]([^'"]+)['"]/gm;
  let match;
  while ((match = importPattern.exec(content)) !== null) {
    const importPath = match[1];
    // Skip dart: SDK imports
    if (importPath.startsWith('dart:'))
      continue;
    // Skip package imports that aren't the current package
    if (importPath.startsWith('package:')) {
      const resolved = resolveDartPackageImport(importPath, projectRoot, fileSet);
      if (resolved)
        deps.push(resolved);
      continue;
    }
    // Relative import: resolve against current file directory
    const resolved = path.normalize(path.join(fileDir, importPath));
    if (fileSet.has(resolved)) {
      deps.push(resolved);
    }
  }
  return deps;
}
/**
 * Resolve a package: import to a project-relative file path.
 * e.g., "package:ezmodo_app/services/foo.dart" → "desktop/lib/services/foo.dart"
 */
function resolveDartPackageImport(importPath, projectRoot, fileSet) {
  // Extract package name and path within package
  // package:foo/bar/baz.dart → package=foo, subPath=bar/baz.dart
  const match = importPath.match(/^package:(\w+)\/(.+)$/);
  if (!match)
    return null;
  const packageName = match[1];
  const subPath = match[2];
  // Try to find the package by looking for pubspec.yaml files
  // Common locations: root, or subdirectories like desktop/, web/, etc.
  const candidates = [
    '', 'desktop', 'web', 'cli', 'functions', 'packages/' + packageName,
  ];
  for (const dir of candidates) {
    const pubspecPath = path.join(projectRoot, dir, 'pubspec.yaml');
    if (fs.existsSync(pubspecPath)) {
      try {
        const pubspecContent = fs.readFileSync(pubspecPath, 'utf-8');
        const nameMatch = pubspecContent.match(/^name:\s*(\S+)/m);
        if (nameMatch && nameMatch[1] === packageName) {
          // Found the package — resolve to lib/ directory
          const libPath = dir ? `${dir}/lib/${subPath}` : `lib/${subPath}`;
          if (fileSet.has(libPath))
            return libPath;
        }
      }
      catch { /* skip */ }
    }
  }
  return null;
}
// ============================================================================
// Python Import Detection
// ============================================================================
/** Common Python stdlib modules to skip */
const PYTHON_STDLIB = new Set([
  'abc', 'argparse', 'ast', 'asyncio', 'base64', 'bisect', 'builtins',
  'calendar', 'cgi', 'cmd', 'codecs', 'collections', 'concurrent',
  'configparser', 'contextlib', 'copy', 'csv', 'ctypes', 'dataclasses',
  'datetime', 'decimal', 'difflib', 'dis', 'email', 'enum', 'errno',
  'fcntl', 'filecmp', 'fileinput', 'fnmatch', 'fractions', 'ftplib',
  'functools', 'gc', 'getpass', 'gettext', 'glob', 'gzip', 'hashlib',
  'heapq', 'hmac', 'html', 'http', 'imaplib', 'importlib', 'inspect',
  'io', 'itertools', 'json', 'keyword', 'linecache', 'locale', 'logging',
  'lzma', 'mailbox', 'math', 'mimetypes', 'mmap', 'multiprocessing',
  'numbers', 'operator', 'os', 'pathlib', 'pickle', 'pkgutil', 'platform',
  'plistlib', 'poplib', 'posixpath', 'pprint', 'profile', 'pstats',
  'queue', 'random', 're', 'readline', 'reprlib', 'resource',
  'sched', 'secrets', 'select', 'selectors', 'shelve', 'shlex', 'shutil',
  'signal', 'site', 'smtplib', 'socket', 'sqlite3', 'ssl', 'stat',
  'statistics', 'string', 'struct', 'subprocess', 'sys', 'syslog',
  'tarfile', 'tempfile', 'termios', 'textwrap', 'threading', 'time',
  'timeit', 'token', 'tokenize', 'tomllib', 'trace', 'traceback',
  'tracemalloc', 'tty', 'types', 'typing', 'typing_extensions',
  'unicodedata', 'unittest', 'urllib', 'uuid', 'venv', 'warnings',
  'wave', 'weakref', 'webbrowser', 'xml', 'xmlrpc', 'zipfile', 'zipimport',
  'zlib', '_thread', '__future__',
]);
function detectPythonImports(content, filePath, _projectRoot, fileSet, pyPackageIndex) {
  const deps = [];
  const fileDir = path.dirname(filePath);
  // Match: import foo, import foo.bar
  const importPattern = /^import\s+([\w.]+)/gm;
  // Match: from foo import bar, from foo.bar import baz
  const fromPattern = /^from\s+([\w.]+)\s+import/gm;
  // Match: from . import foo, from .. import foo, from .foo import bar
  const relativePattern = /^from\s+(\.+[\w.]*)\s+import/gm;
  // Absolute imports: import foo / from foo import bar
  for (const pattern of [importPattern, fromPattern]) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      const modulePath = match[1];
      const topModule = modulePath.split('.')[0];
      // Skip stdlib and likely third-party
      if (PYTHON_STDLIB.has(topModule))
        continue;
      // Try to resolve as a project-internal module
      const resolved = resolvePythonModule(modulePath, fileSet, pyPackageIndex);
      if (resolved)
        deps.push(...resolved);
    }
  }
  // Relative imports: from . import foo / from ..bar import baz
  let relMatch;
  while ((relMatch = relativePattern.exec(content)) !== null) {
    const rawPath = relMatch[1];
    const resolved = resolvePythonRelativeImport(rawPath, fileDir, fileSet, pyPackageIndex);
    if (resolved)
      deps.push(...resolved);
  }
  return deps;
}
function resolvePythonModule(modulePath, fileSet, pyPackageIndex) {
  // Convert dot-separated module path to directory path
  // e.g., "myapp.models.user" → "myapp/models/user"
  const parts = modulePath.split('.');
  const asPath = parts.join('/');
  // Try as a direct file: myapp/models/user.py
  if (fileSet.has(asPath + '.py'))
    return [asPath + '.py'];
    // Try as a package: myapp/models/user/__init__.py
  if (fileSet.has(asPath + '/__init__.py'))
    return [asPath + '/__init__.py'];
    // Try as a package directory (return all .py files in it)
  const pkgFiles = pyPackageIndex.get(asPath);
  if (pkgFiles)
    return pkgFiles.filter((f) => !f.endsWith('_test.py') && !path.basename(f).startsWith('test_'));
    // Try progressively shorter paths (from myapp.models.user → myapp.models → myapp)
  for (let i = parts.length - 1; i >= 1; i--) {
    const parentPath = parts.slice(0, i).join('/');
    const childName = parts[i];
    // Check parent/child.py
    if (fileSet.has(`${parentPath}/${childName}.py`)) {
      return [`${parentPath}/${childName}.py`];
    }
    // Check if parent is a package with __init__.py
    if (fileSet.has(`${parentPath}/__init__.py`)) {
      return [`${parentPath}/__init__.py`];
    }
  }
  return null;
}
function resolvePythonRelativeImport(rawPath, fileDir, fileSet, pyPackageIndex) {
  // Count leading dots
  let dots = 0;
  while (dots < rawPath.length && rawPath[dots] === '.')
    dots++;
  const modulePart = rawPath.slice(dots);
  // Navigate up directories based on dot count
  let baseDir = fileDir;
  for (let i = 1; i < dots; i++) {
    baseDir = path.dirname(baseDir);
  }
  if (!modulePart) {
    // from . import something — refers to __init__.py in current package
    if (fileSet.has(`${baseDir}/__init__.py`)) {
      return [`${baseDir}/__init__.py`];
    }
    return null;
  }
  // Resolve the module part relative to baseDir
  const parts = modulePart.split('.');
  const resolved = path.join(baseDir, ...parts);
  // Try as file
  if (fileSet.has(resolved + '.py'))
    return [resolved + '.py'];
    // Try as package
  if (fileSet.has(resolved + '/__init__.py'))
    return [resolved + '/__init__.py'];
    // Try as directory
  const pkgFiles = pyPackageIndex.get(resolved);
  if (pkgFiles)
    return pkgFiles.filter((f) => !f.endsWith('_test.py') && !path.basename(f).startsWith('test_'));
  return null;
}
// ============================================================================
// Test → Source File Mapping
// ============================================================================
function detectTestSource(filePath, fileSet) {
  // TypeScript test files: foo.test.ts → foo.ts
  const tsTestMatch = filePath.match(/^(.+)\.(test|spec)\.(ts|tsx|js|jsx)$/);
  if (tsTestMatch) {
    const sourcePath = `${tsTestMatch[1]}.${tsTestMatch[3]}`;
    if (fileSet.has(sourcePath))
      return sourcePath;
  }
  // Files in __tests__ directory: __tests__/foo.test.ts → ../foo.ts
  if (filePath.includes('__tests__/')) {
    const basename = path.basename(filePath).replace(/\.(test|spec)\./, '.');
    const parentDir = path.dirname(path.dirname(filePath));
    const sourcePath = path.join(parentDir, basename);
    if (fileSet.has(sourcePath))
      return sourcePath;
  }
  // Java/Kotlin test files: src/test/.../FooTest.java → src/main/.../Foo.java
  if (['.java', '.kt'].includes(path.extname(filePath)) && filePath.includes('src/test/')) {
    const sourcePath = filePath
      .replace('src/test/', 'src/main/')
      .replace(/Test\.(java|kt)$/, '.$1');
    if (fileSet.has(sourcePath))
      return sourcePath;
  }
  // Ruby test files: spec/models/user_spec.rb → app/models/user.rb
  if (filePath.endsWith('_spec.rb') && filePath.includes('spec/')) {
    const sourcePath = filePath
      .replace('spec/', 'app/')
      .replace('_spec.rb', '.rb');
    if (fileSet.has(sourcePath))
      return sourcePath;
    // Also try lib/
    const libPath = filePath
      .replace('spec/', 'lib/')
      .replace('_spec.rb', '.rb');
    if (fileSet.has(libPath))
      return libPath;
  }
  if (filePath.endsWith('_test.rb') && filePath.includes('test/')) {
    const sourcePath = filePath
      .replace('test/', 'app/')
      .replace('_test.rb', '.rb');
    if (fileSet.has(sourcePath))
      return sourcePath;
  }
  // C++ test files: auto-handled by header↔source pairing in detectCppImports
  // C# test files: Tests/FooTests.cs → Foo.cs
  if (filePath.endsWith('.cs') && (filePath.includes('Tests/') || filePath.includes('.Tests/'))) {
    const basename = path.basename(filePath, '.cs').replace(/Tests$/, '');
    for (const f of fileSet) {
      if (f.endsWith(`/${basename}.cs`) && !f.includes('Tests/') && !f.includes('.Tests/')) {
        return f;
      }
    }
  }
  // Swift test files: Tests/FooTests.swift → Sources/Foo.swift
  if (filePath.endsWith('.swift') && filePath.includes('/Tests/')) {
    const basename = path.basename(filePath, '.swift').replace(/Tests$/, '');
    for (const f of fileSet) {
      if (f.endsWith(`/${basename}.swift`) && f.includes('/Sources/')) {
        return f;
      }
    }
  }
  // PHP test files: tests/FooTest.php → src/Foo.php or app/Foo.php
  if (filePath.endsWith('Test.php') && filePath.includes('tests/')) {
    const sourcePath = filePath.replace('tests/', 'src/').replace(/Test\.php$/, '.php');
    if (fileSet.has(sourcePath))
      return sourcePath;
    const appPath = filePath.replace('tests/', 'app/').replace(/Test\.php$/, '.php');
    if (fileSet.has(appPath))
      return appPath;
  }
  // Dart test files: test/foo_test.dart → lib/foo.dart
  if (filePath.endsWith('_test.dart')) {
    const basename = path.basename(filePath, '_test.dart');
    const dir = path.dirname(filePath);
    // test/foo_test.dart → lib/foo.dart (replace test/ with lib/)
    const sourcePath = dir.replace(/\btest\b/, 'lib') + '/' + basename + '.dart';
    if (fileSet.has(sourcePath))
      return sourcePath;
    // Also try: test/services/foo_test.dart → lib/services/foo.dart
    const sourcePathNorm = path.normalize(sourcePath);
    if (fileSet.has(sourcePathNorm))
      return sourcePathNorm;
  }
  // Rust test files: tests/test_foo.rs or foo_test.rs
  if (filePath.endsWith('.rs')) {
    if (filePath.includes('/tests/')) {
      // Integration tests in tests/ dir — try to find matching src file
      const basename = path.basename(filePath, '.rs');
      for (const f of fileSet) {
        if (f.endsWith(`/${basename}.rs`) && f.includes('src/')) {
          return f;
        }
      }
    }
  }
  // Python test files: test_foo.py → foo.py, foo_test.py → foo.py
  if (filePath.endsWith('.py')) {
    const basename = path.basename(filePath, '.py');
    const dir = path.dirname(filePath);
    // test_foo.py → foo.py
    if (basename.startsWith('test_')) {
      const sourceName = basename.slice(5) + '.py';
      const sourcePath = path.join(dir, sourceName);
      if (fileSet.has(sourcePath))
        return sourcePath;
      // Also check parent directory (tests/test_foo.py → foo.py)
      const parentSourcePath = path.join(path.dirname(dir), sourceName);
      if (fileSet.has(parentSourcePath))
        return parentSourcePath;
    }
    // foo_test.py → foo.py
    if (basename.endsWith('_test')) {
      const sourceName = basename.slice(0, -5) + '.py';
      const sourcePath = path.join(dir, sourceName);
      if (fileSet.has(sourcePath))
        return sourcePath;
    }
    // conftest.py → maps to __init__.py in same dir
    if (basename === 'conftest') {
      const initPath = path.join(dir, '__init__.py');
      if (fileSet.has(initPath))
        return initPath;
    }
  }
  // Go test files: foo_test.go → foo.go
  if (filePath.endsWith('_test.go')) {
    const sourcePath = filePath.replace('_test.go', '.go');
    if (fileSet.has(sourcePath))
      return sourcePath;
  }
  // Go integration tests: integration_test/foo_integration_test.go → internal/...
  if (filePath.includes('integration_test/')) {
    const basename = path.basename(filePath).replace('_integration_test.go', '.go');
    // Try to find matching file in internal/
    for (const f of fileSet) {
      if (f.endsWith(`/${basename}`) && f.includes('internal/')) {
        return f;
      }
    }
  }
  return null;
}
