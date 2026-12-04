// @ts-check
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import ts from 'typescript';

/** @typedef {{rule: string, path: string, detail: string}} Finding */
/** @typedef {{rule: string, name: string, line: number}} Marker */

const floorFile = 'docs/coverage-baseline.json';
const protectedPaths = [
  /^\.github\/(?:workflows|actions|test-integrity)\//,
  /^(?:AGENTS\.md|docs\/TESTING\.md|package(?:-lock)?\.json|\.npmrc|\.gitattributes)$/,
  /^(?:tsconfig(?:\.[\w-]+)*\.json|eslint\.config\..+|stryker(?:\.[\w-]+)*\..+|playwright\.config\..+)$/,
  /^qa\/(?:racing|mutation|reliability)\//,
  /^scripts\/(?:check-|test-|mutation|flake-hunt|audit-history|.*coverage).*\.(?:mjs|ts)$/,
  /^tests\/(?:check-test-integrity\.test\.mjs|test-integrity-approval\.test\.mjs|racing-coverage\.test\.mjs|mutation-ratchet\.test\.mjs|reliability\.test\.ts|check-coverage\.mjs|utility-coverage\.mjs|visual\.ts|quarantine\.json)$/,
  /^docs\/(?:coverage-baseline\.json|testing\/[^/]*(?:baseline|budget)[^/]*\.(?:json|md))$/i,
];

/** @param {string[]} args */
function git(...args) {
  const bytes = execFileSync('git', ['--no-replace-objects', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  });
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

/** @param {string | undefined} sha @param {string} name */
function commit(sha, name) {
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`${name} must be a full Git commit SHA.`);
  try {
    if (git('cat-file', '-t', sha).trim() === 'commit') return sha;
  } catch {
    // cat-file exits nonzero when the object has not been fetched.
  }
  throw new Error(`${name} does not identify an available commit: ${sha}`);
}

/** @param {string} base @param {string} head */
function* changes(base, head) {
  const fields = git('diff', '--raw', '--no-abbrev', '-z', '--no-ext-diff', '--no-textconv',
    '--ignore-submodules=none', '--find-renames', base, head, '--').split('\0');
  for (let i = 0; i < fields.length - 1;) {
    const header = /^:(\d+) (\d+) ([0-9a-f]{40}) ([0-9a-f]{40}) ([ADMRT])\d*$/.exec(fields[i++] ?? '');
    const oldPath = fields[i++];
    if (!header || !oldPath) throw new Error('Invalid Git raw diff record.');
    const [, oldMode, newMode, before, after, status] = header;
    const newPath = status === 'R' ? fields[i++] : oldPath;
    if (!newPath || !oldMode || !newMode || !before || !after) throw new Error('Incomplete Git raw diff record.');
    yield { oldPath, newPath, oldMode, newMode, before, after, status };
  }
}

/** @param {ts.Expression} node @returns {string[]} */
function callPath(node) {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) return [...callPath(node.expression), node.name.text];
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return [...callPath(node.expression), node.argumentExpression.text];
  return [];
}

const markerRules = new Map([
  ['only', 'focused-test'], ['skip', 'skipped-test'], ['fixme', 'skipped-test'], ['todo', 'todo-test'],
]);
const assertionMethods = new Set(Object.keys(assert).filter(key => typeof Reflect.get(assert, key) === 'function'));

/** Inline node:test options and Playwright annotations can restrict a test without a method call.
 * @param {ts.ObjectLiteralExpression} options @param {(flag: string) => void} mark */
function inspectOptions(options, mark) {
  for (const prop of options.properties) {
    if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
    if (!ts.isIdentifier(prop.name) && !ts.isStringLiteralLike(prop.name)) continue;
    if (ts.isShorthandPropertyAssignment(prop)) {
      mark(prop.name.text);
      continue;
    }
    const value = prop.initializer;
    if (value.kind !== ts.SyntaxKind.FalseKeyword) mark(prop.name.text);
    if (prop.name.text !== 'annotation') continue;
    for (const item of ts.isArrayLiteralExpression(value) ? value.elements : [value]) {
      if (!ts.isObjectLiteralExpression(item)) continue;
      for (const field of item.properties) {
        if (ts.isPropertyAssignment(field) && (ts.isIdentifier(field.name) || ts.isStringLiteralLike(field.name)) &&
            field.name.text === 'type' && ts.isStringLiteralLike(field.initializer)) mark(field.initializer.text);
      }
    }
  }
}

/** @param {string} path @param {string} text */
function inspectTest(path, text) {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  // A partial syntax tree could omit calls after a parse error.
  const parsed = /** @type {ts.SourceFile & {parseDiagnostics: readonly ts.Diagnostic[]}} */ (source);
  if (parsed.parseDiagnostics.length) throw new Error(`Could not parse ${path}.`);
  const assertions = new Set(['assert']);
  const namedAssertions = new Set();
  const expects = new Set(['expect']);
  const runners = new Set(['test', 'it', 'describe', 'suite']);
  const namespaces = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const module = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    const isAssert = /^(?:node:)?assert(?:\/strict)?$/.test(module);
    const isRunner = ['node:test', '@playwright/test'].includes(module);
    if (clause?.name && isAssert) assertions.add(clause.name.text);
    if (clause?.name && isRunner) runners.add(clause.name.text);
    if (bindings && ts.isNamespaceImport(bindings) && isAssert) assertions.add(bindings.name.text);
    if (bindings && ts.isNamespaceImport(bindings) && isRunner) namespaces.add(bindings.name.text);
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const item of bindings.elements) {
      const original = (item.propertyName ?? item.name).text;
      if (isAssert && original === 'strict') assertions.add(item.name.text);
      else if (isAssert && assertionMethods.has(original)) namedAssertions.add(item.name.text);
      if (isRunner && ['test', 'it', 'describe', 'suite'].includes(original)) runners.add(item.name.text);
      if (module === '@playwright/test' && original === 'expect') expects.add(item.name.text);
    }
  }

  let count = 0;
  /** @type {Marker[]} */
  const markers = [];
  /** @param {ts.Node} node @param {string} context @param {Set<string>} receivers */
  function visit(node, context, receivers) {
    let declaresTest = false;
    if (ts.isCallExpression(node)) {
      const path = callPath(node.expression);
      if (namespaces.has(path[0])) path.shift();
      const root = path[0] ?? '';
      const method = path.at(-1) ?? '';
      if ((assertions.has(root) && (path.length === 1 || assertionMethods.has(method))) ||
          (path.length === 1 && namedAssertions.has(root)) ||
          (receivers.has(root) && path[1] === 'assert' && assertionMethods.has(method))) count++;
      if (ts.isPropertyAccessExpression(node.expression) && /^to[A-Z]/.test(method)) {
        let subject = node.expression.expression;
        while (ts.isPropertyAccessExpression(subject)) subject = subject.expression;
        if (ts.isCallExpression(subject)) {
          const matcher = callPath(subject.expression);
          if (namespaces.has(matcher[0])) matcher.shift();
          if (expects.has(matcher[0] ?? '')) count++;
        }
      }

      const isContext = receivers.has(root);
      const isRunner = runners.has(root) || (isContext && path[1] === 'test');
      declaresTest = isRunner;
      if (isRunner && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) context = node.arguments[0].text;
      /** @param {string} flag */
      function mark(flag) {
        const rule = markerRules.get(flag);
        if (rule) markers.push({ rule, name: context, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 });
      }
      if (isRunner || isContext) {
        for (const property of path.slice(1)) mark(property);
        if (isContext && method === 'runOnly' && node.arguments[0]?.kind !== ts.SyntaxKind.FalseKeyword) mark('only');
      }
      if (['fit', 'fdescribe', 'xit', 'xdescribe', 'xtest'].includes(root)) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) context = arg.text;
        mark(root.startsWith('f') ? 'only' : 'skip');
      }
      if (isRunner) {
        for (const arg of node.arguments) {
          if (ts.isObjectLiteralExpression(arg)) inspectOptions(arg, mark);
        }
      }
    }
    ts.forEachChild(node, child => {
      if (declaresTest && (ts.isArrowFunction(child) || ts.isFunctionExpression(child))) {
        // node:test passes TestContext first. Playwright passes fixtures followed by TestInfo.
        const local = new Set(receivers);
        for (const parameter of child.parameters.slice(0, 2)) {
          if (ts.isIdentifier(parameter.name)) local.add(parameter.name.text);
        }
        visit(child, context, local);
      } else {
        visit(child, context, receivers);
      }
    });
  }
  visit(source, '', new Set());
  return { count, markers };
}

/** @param {string} oldPath @param {string} path @param {string} before @param {string} after @param {Finding[]} findings */
function compareTests(oldPath, path, before, after, findings) {
  const old = inspectTest(oldPath, before);
  const next = inspectTest(path, after);
  if (next.count < old.count) findings.push({ rule: 'assertion-loss', path, detail: `${old.count} -> ${next.count}` });
  const remaining = new Map();
  /** @param {Marker} marker */
  const key = marker => JSON.stringify([marker.rule, marker.name]);
  for (const marker of old.markers) remaining.set(key(marker), (remaining.get(key(marker)) ?? 0) + 1);
  for (const marker of next.markers) {
    const count = remaining.get(key(marker)) ?? 0;
    if (count > 0) remaining.set(key(marker), count - 1);
    else findings.push({ rule: marker.rule, path, detail: `Line ${marker.line}: ${marker.name}` });
  }
}

/** @param {string} oldText @param {string} newText @param {Finding[]} findings */
function compareFloors(oldText, newText, findings) {
  const previous = JSON.parse(oldText);
  const proposed = newText ? JSON.parse(newText) : {};
  for (const [group, metrics] of Object.entries(previous)) {
    for (const [metric, old] of Object.entries(metrics)) {
      const value = proposed?.[group]?.[metric];
      if (!Number.isFinite(value) || value < old)
        findings.push({ rule: 'lowered-floor', path: floorFile, detail: `${group}/${metric}: ${old} -> ${JSON.stringify(value) ?? 'missing'}` });
    }
  }
}

/** @param {NodeJS.ProcessEnv} env */
export function run(env) {
  /** @type {Finding[]} */
  const findings = [];
  const report = { base: env.BASE_SHA ?? null, head: env.HEAD_SHA ?? null, override: env.INTEGRITY_OVERRIDE === '1', findings };
  try {
    const base = commit(env.BASE_SHA, 'BASE_SHA');
    const head = commit(env.HEAD_SHA, 'HEAD_SHA');
    for (const { oldPath, newPath, oldMode, newMode, before, after, status } of changes(base, head)) {
      const wasTest = oldPath.startsWith('tests/') && status !== 'A';
      const isTest = newPath.startsWith('tests/') && status !== 'D';
      const code = /\.[cm]?[jt]sx?$/i;
      for (const path of new Set([oldPath, newPath])) {
        if (protectedPaths.some(pattern => pattern.test(path))) findings.push({ rule: 'protected-file', path, detail: status ?? 'modified' });
      }
      const oldCode = wasTest && code.test(oldPath) && oldMode.startsWith('100');
      const newCode = isTest && code.test(newPath) && newMode.startsWith('100');
      if (wasTest && (!isTest || (oldCode && !newCode))) {
        findings.push({ rule: 'deleted-test', path: oldPath, detail: status === 'D' ? 'Deleted' : `Moved or replaced: ${newPath}` });
      }
      if (newCode) compareTests(oldPath, newPath, oldCode ? git('cat-file', 'blob', before) : '', git('cat-file', 'blob', after), findings);
      if (oldPath === floorFile && status !== 'A') {
        compareFloors(git('cat-file', 'blob', before), newPath === floorFile && newMode.startsWith('100') ? git('cat-file', 'blob', after) : '', findings);
      }
    }
    console.log(JSON.stringify(report));
    return findings.length && !report.override ? 1 : 0;
  } catch (error) {
    console.log(JSON.stringify({ ...report, error: error instanceof Error ? error.message : String(error) }));
    return 2;
  }
}
