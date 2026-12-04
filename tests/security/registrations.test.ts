import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import express, { type Express } from 'express';
import pg from 'pg';
import ts from 'typescript';
import { createApp } from '../../src/app.js';
import { policy } from './policy.js';

function sourceFile(path: string) {
  return ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
}

function expandOperations(routes: string[]) {
  // Express owns the method and path. The two dispatchers define the allowed final action segments.
  const substitutions = new Map<string, string[]>();
  const application = sourceFile('src/applications.ts');
  const racing = sourceFile('racing/server.js');
  const transitions: string[] = [], roomActions: string[] = [], bases: string[] = [], sockets: string[] = [];
  function applicationActions(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText() === 'actions' && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
      for (const prop of node.initializer.properties) {
        assert.ok(ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name), 'Review the application action table.');
        transitions.push(prop.name.text);
      }
    }
    ts.forEachChild(node, applicationActions);
  }
  function racingActions(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && node.name.getText() === 'base' && node.initializer) {
      assert.ok(ts.isStringLiteral(node.initializer), 'Review racing base path.');
      bases.push(node.initializer.text);
    }
    if (ts.isSwitchStatement(node) && node.expression.getText() === 'req.params.action') {
      for (const clause of node.caseBlock.clauses) {
        if (ts.isDefaultClause(clause)) continue;
        assert.ok(ts.isStringLiteral(clause.expression), 'Review the racing action dispatcher.');
        roomActions.push(clause.expression.text);
      }
    }
    if (ts.isBinaryExpression(node) && node.left.getText() === 'url.pathname' && node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
      const expected = node.right;
      assert.ok(ts.isBinaryExpression(expected) && expected.left.getText() === 'base' &&
        expected.operatorToken.kind === ts.SyntaxKind.PlusToken && ts.isStringLiteral(expected.right), 'Review racing upgrade path.');
      sockets.push(expected.right.text);
    }
    ts.forEachChild(node, racingActions);
  }
  applicationActions(application);
  racingActions(racing);
  assert.ok(transitions.length && roomActions.length);
  assert.equal(bases.length, 1, 'Review racing base path.');
  assert.equal(sockets.length, 1, 'Review racing upgrade inventory.');
  substitutions.set('POST /api/admin/applications/:id/:action', transitions);
  substitutions.set('POST ' + bases[0] + '/:action', roomActions);
  return routes.flatMap(route => {
    const actions = substitutions.get(route);
    return actions ? actions.map(value => route.replace(/:action$/, value)) : [route];
  }).concat('UPGRADE ' + bases[0] + sockets[0]);
}

function assertClassified(t: TestContext, extra?: (app: Express) => void) {
  const routes: { path: string | string[]; methods: object }[] = [];
  const mounts: string[] = [];
  // Each test file is isolated by node:test. Observe registration before constructing the app.
  const originalRoute = express.application.route;
  t.mock.method(express.application, 'route', function(this: Express, path: string | string[]) {
    const route = Reflect.apply(originalRoute, this, [path]);
    assert.ok('methods' in route && route.methods && typeof route.methods === 'object');
    routes.push({ path, methods: route.methods });
    return route;
  });
  const originalUse = express.application.use;
  t.mock.method(express.application, 'use', function(this: Express, ...args: unknown[]) {
    for (const fn of args.flat()) {
      if (typeof fn !== 'function') continue;
      assert.ok(!('stack' in fn), 'Review nested router inventory.');
      if (fn.name === 'serveStatic') mounts.push('STATIC ' + (typeof args[0] === 'string' ? args[0] : '/'));
    }
    return Reflect.apply(originalUse, this, args);
  });
  const pool = new pg.Pool();
  t.after(() => pool.end());
  const app = createApp(pool, { databaseUrl: '', sessionSecret: 'synthetic'.repeat(8), origin: 'http://127.0.0.1', port: 0, secureCookies: false });
  extra?.(app);
  const server = createServer(app);
  app.locals.attachRacing(server);
  t.after(() => { server.emit('close'); });
  assert.equal(server.listenerCount('upgrade'), 1, 'Review server upgrade inventory.');
  const observed = routes.flatMap(route => Object.keys(route.methods).flatMap(method =>
    [route.path].flat().map(path => method.toUpperCase() + ' ' + path)));
  const actual = expandOperations([...observed, ...mounts]).sort();
  const expected = policy.flatMap(group => group.routes).sort();
  assert.deepEqual(actual, expected, 'Every observed operation needs a reviewed access and side-effect classification.');
  return { explicitHttp: observed.length, expanded: actual.length };
}

test('every local registration is classified, including aliases, actions, static mounts and upgrade', t => {
  const result = assertClassified(t);
  console.log('Registered HTTP method/path pairs:', result.explicitHttp, 'classified operations:', result.expanded);
});

test('a newly registered route requires an explicit classification', t => {
  assert.throws(() => assertClassified(t, app => app.get('/fixture-new-route', (_req, res) => res.sendStatus(204))),
    /Every observed operation needs a reviewed access/);
});
