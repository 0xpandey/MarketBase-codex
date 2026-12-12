import path from 'node:path';

// Module files live under modules/<name>/<domain|application|transport|infrastructure>.
// Other modules are reachable only through their index.js; domain and application
// code cannot import adapters, HTTP frameworks, or external implementation packages.
export function parseImports(source) {
  const imports = [];
  const pattern =
    /(?:import|export)\s+(?:[\s\S]*?\sfrom\s*)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of source.matchAll(pattern)) imports.push(match[1] ?? match[2]);
  return imports;
}

export function moduleLocation(filePath) {
  if (typeof filePath !== 'string') return null;
  const normalized = filePath.replaceAll('\\', '/');
  const match = normalized.match(/(?:^|\/)modules\/([^/]+)(?:\/([^/]+))?/);
  if (!match) return null;
  return {
    name: match[1],
    layer: !match[2] || match[2] === 'index.js' ? 'public' : match[2],
    normalized,
  };
}

export function inspectModuleImport(fromPath, toPath, specifier = '') {
  const source = moduleLocation(fromPath);
  const target = moduleLocation(toPath);
  if (!source) {
    if (!target) return null;
    const targetPublicEntry = target.layer === 'public';
    return targetPublicEntry ? null : `Imports into modules/${target.name} must use its index.js.`;
  }

  if (!target) {
    const normalizedTarget = toPath?.replaceAll('\\', '/') ?? '';
    if (
      source.layer === 'infrastructure' &&
      (normalizedTarget.endsWith('apps/api/src/infrastructure/database/connection.js') ||
        normalizedTarget.endsWith('apps/api/src/infrastructure/database/transactions.js'))
    ) {
      return null;
    }
    if (specifier === '@marketpulse/shared') return null;
    if (normalizedTarget.includes('/shared/')) return null;
    if (!specifier.startsWith('.') && ['domain', 'application', 'public'].includes(source.layer)) {
      return `${source.layer} must not depend directly on package "${specifier}".`;
    }
    if (specifier.startsWith('.') || !['transport', 'infrastructure'].includes(source.layer)) {
      return `${source.layer} may depend only on its module, shared code, or a public module interface.`;
    }
    return null;
  }

  const targetPublicEntry = target.layer === 'public';
  if (source?.name !== target.name && !targetPublicEntry) {
    return `Cross-module imports must use modules/${target.name}/index.js.`;
  }
  if (
    source?.layer === 'public' &&
    source.name === 'identity' &&
    target?.name === 'identity' &&
    target.layer === 'infrastructure' &&
    target.normalized.endsWith('/identity/infrastructure/runtime.js')
  ) {
    return null;
  }
  if (
    source?.layer === 'public' &&
    source.name === 'companies' &&
    target?.name === 'companies' &&
    target.layer === 'infrastructure' &&
    target.normalized.endsWith('/companies/infrastructure/runtime.js')
  ) {
    return null;
  }
  if (
    source?.layer === 'public' &&
    [
      'activities',
      'contacts',
      'leads',
      'campaigns',
      'demoEnquiries',
      'tasks',
      'notifications',
      'privacy',
    ].includes(source.name) &&
    target?.name === source.name &&
    target.layer === 'infrastructure' &&
    target.normalized.endsWith(`/${source.name}/infrastructure/runtime.js`)
  ) {
    return null;
  }
  if (!source || source.name !== target.name) return null;

  const allowedLayers = {
    domain: new Set(['domain', 'shared']),
    application: new Set(['domain', 'application', 'shared', 'public']),
    transport: new Set(['domain', 'application', 'transport', 'shared', 'public']),
    infrastructure: new Set(['domain', 'application', 'infrastructure', 'shared', 'public']),
    public: new Set(['application']),
  };
  if (!allowedLayers[source.layer]) return `Unknown module layer "${source.layer}".`;
  if (!allowedLayers[source.layer].has(target.layer)) {
    return `${source.layer} must not depend on ${target.layer}.`;
  }
  if (!specifier.startsWith('.') && ['domain', 'application', 'public'].includes(source.layer)) {
    return `${source.layer} must not depend directly on package "${specifier}".`;
  }
  return null;
}

export function findImportCycles(graph) {
  const visiting = new Set();
  const visited = new Set();
  const cycles = [];
  const stack = [];

  function visit(filePath) {
    if (visiting.has(filePath)) {
      const start = stack.indexOf(filePath);
      cycles.push([...stack.slice(start), filePath]);
      return;
    }
    if (visited.has(filePath)) return;
    visiting.add(filePath);
    stack.push(filePath);
    for (const dependency of graph.get(filePath) ?? []) {
      if (graph.has(dependency)) visit(dependency);
    }
    stack.pop();
    visiting.delete(filePath);
    visited.add(filePath);
  }

  for (const filePath of graph.keys()) visit(filePath);
  return cycles;
}

export function resolveRelativeImport(fromFile, specifier, files) {
  if (!specifier.startsWith('.')) return null;
  const base = path.posix.normalize(
    path.posix.join(path.posix.dirname(fromFile.replaceAll('\\', '/')), specifier),
  );
  const candidates = [base, `${base}.js`, `${base}/index.js`];
  return candidates.find((candidate) => files.has(candidate)) ?? null;
}
