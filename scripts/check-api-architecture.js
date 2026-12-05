import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  findImportCycles,
  inspectModuleImport,
  parseImports,
  resolveRelativeImport,
} from '../apps/api/src/architecture/boundaries.js';

const apiRoot = path.resolve('apps/api/src');

async function collectJavaScriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return collectJavaScriptFiles(entryPath);
      return entry.isFile() && entry.name.endsWith('.js') ? [entryPath] : [];
    }),
  );
  return nested.flat();
}

// Tests may import test runners and private module implementation details; only
// production JavaScript participates in the module dependency graph.
const absoluteFiles = (await collectJavaScriptFiles(apiRoot)).filter(
  (file) => !file.endsWith('.test.js'),
);
const files = new Set(
  absoluteFiles.map((file) => path.relative(process.cwd(), file).replaceAll('\\', '/')),
);
const graph = new Map();
const violations = [];

for (const file of files) {
  const source = await readFile(file, 'utf8');
  const dependencies = [];
  for (const specifier of parseImports(source)) {
    const resolved = resolveRelativeImport(file, specifier, files);
    if (!resolved) continue;
    dependencies.push(resolved);
    const violation = inspectModuleImport(file, resolved, specifier);
    if (violation) violations.push(`${file}: ${violation} (${resolved})`);
  }
  for (const specifier of parseImports(source).filter((item) => !item.startsWith('.'))) {
    const violation = inspectModuleImport(file, null, specifier);
    if (violation) violations.push(`${file}: ${violation}`);
  }
  graph.set(file, dependencies);
}

for (const cycle of findImportCycles(graph)) violations.push(`Import cycle: ${cycle.join(' -> ')}`);
if (violations.length) {
  console.error(violations.join('\n'));
  process.exitCode = 1;
} else {
  console.log(
    `API architecture check passed (${files.size} JavaScript files; no module boundary violations or cycles).`,
  );
}
