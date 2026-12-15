import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

async function moduleAt(modulePath, sentry = {}, browser = {}, runtime = {}) {
  const cache = new Map();
  const load = file => {
    file = pathResolve(file);
    if (cache.has(file)) return cache.get(file);
    const exports = {}; cache.set(file, exports);
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
    const context = { exports, require: name => name.startsWith('.') ? load(path.join(path.dirname(file), name + '.ts')) : sentry,
      window: {location: {pathname: '/staff/claims'}, dispatchEvent: () => false, ...browser}, performance: {now: () => 100}, process: {env: {}}, structuredClone, CustomEvent: class { constructor(type, options) { this.type=type; Object.assign(this, options); } }, Error, Headers, AbortController, DOMException, setTimeout, clearTimeout, ...runtime };
    vm.runInNewContext(code, context);
    return exports;
  };
  const pathResolve = file => path.resolve(file);
  return load(modulePath);

}

test('deadline AbortError is recorded as timeout while caller cancellation stays silent', async () => {
  let deadline;
  const { requestTimeout, requestFailure } = await moduleAt('app/lib/requestTimeout.ts', {}, {}, {
    setTimeout: fn => { deadline = fn; return 1; }, clearTimeout: () => {},
  });
  const events = [];
  const telemetry = await moduleAt('app/lib/apiTelemetry.ts', {
    isInitialized: () => true, addBreadcrumb: () => {}, captureMessage: (...args) => events.push(args),
  });
  const abort = new DOMException('private browser message', 'AbortError');
  const timeout = requestTimeout(20000);
  deadline();
  assert.equal(timeout.timedOut(), true);
  const failure = requestFailure(abort, timeout.signal);
  assert.equal(failure.name, 'TimeoutError');
  telemetry.recordAPI('/me/documents?secret=private', 'GET', 0, undefined, failure);
  assert.equal(events.length, 1);
  assert.equal(events[0][1].tags.failure_kind, 'timeout');
  assert.equal(events[0][1].tags.route, '/me/documents');
  assert.ok(!JSON.stringify(events).includes('private'));
  timeout.dispose();

  const parent = new AbortController();
  const cancelled = requestTimeout(20000, parent.signal);
  parent.abort();
  deadline();
  assert.equal(cancelled.timedOut(), false);
  assert.equal(requestFailure(abort, cancelled.signal), abort);
  telemetry.recordAPI('/me/documents', 'GET', 0, undefined, requestFailure(abort, cancelled.signal));
  assert.equal(events.length, 1);
  cancelled.dispose();
});

test('API failures carry validated references and exclude bodies and query strings', async () => {
  const breadcrumbs = [], events = [];
  const telemetry = await moduleAt('app/lib/apiTelemetry.ts', { isInitialized: () => true, addBreadcrumb: b => breadcrumbs.push(b), captureMessage: (...args) => events.push(args) });
  const id = '550e8400-e29b-41d4-a716-446655440000';
  telemetry.recordAPI(`/claims/${id}?citizen_id=1100000000001`, 'POST', 0, new Response('secret response body', { status: 500, headers: { 'x-request-id': id, 'x-trace-id': 'a'.repeat(32) } }));
  assert.equal(events.length, 1);
  assert.equal(events[0][1].tags.request_id, id);
  assert.equal(events[0][1].tags.route, '/claims/:id');
  assert.ok(!JSON.stringify({ breadcrumbs, events }).includes('1100000000001'));
  assert.ok(!JSON.stringify({ breadcrumbs, events }).includes('secret response body'));
  assert.equal(telemetry.responseReference(new Headers({ 'x-request-id': 'forged' })).requestId, undefined);
  telemetry.recordAPI('/auth/heartbeat', 'POST', 0, new Response(null, {status: 401}));
  telemetry.recordAPI('/claims', 'GET', 0, undefined, Object.assign(new Error('cancel'), {name: 'AbortError'}));
  assert.equal(events.length, 1);
});

test('browser scrubbing removes private links, console text, DOM text, extras and locals', async () => {
  const { scrubEvent, stripQuery, maskDigits } = await moduleAt('app/lib/errorReporting.ts');
  assert.equal(stripQuery('/p/progress/bearer-secret?email=private'), '/p/[redacted]');
  const event = scrubEvent({ extra: { bank_account: 'private' }, request: {url: '/api/public/token?secret=value', headers: { Cookie: 'secret-cookie' }, data: 'body'}, exception: { values: [{value: 'person@example.com 1100000000001', stacktrace: { frames: [{vars: { form: 'secret-form' }}] }}]}, breadcrumbs: [{ category: 'console', message: 'secret-console' }, { category: 'ui.click', message: 'secret-name' }] });
  const serialized = JSON.stringify(event);
  for (const secret of ['bearer-secret','secret-cookie','secret-form','secret-console','secret-name','person@example.com','1100000000001']) assert.ok(!serialized.includes(secret), secret);
  assert.equal(maskDigits('550e8400-e29b-41d4-a716-446655440000'), '550e8400-e29b-41d4-a716-446655440000');
});

test('opt-in reports retain a bounded history without GlitchTip and scrub user descriptions', async () => {
  let snapshot;
  const report = await moduleAt('app/lib/problemReport.ts', {}, { dispatchEvent: event => {snapshot=event.detail; return false;} });
  for (let i=0;i<30;i++) report.rememberDiagnostic({status:500, index:i});
  const body = report.reportBody({message:'Error',history:[],page:'/claims',at:'now',release:'test'}, 'person@example.com 1100000000001 Bearer secret-token');
  for(const secret of ['person@example.com','1100000000001','secret-token']) assert.ok(!body.includes(secret));
  assert.equal(report.showProblem('Error'), true);
  assert.equal(snapshot.history.length, 12);
  assert.equal(snapshot.history[0].index, 18);
  report.rememberDiagnostic({index:999});
  assert.equal(snapshot.history[11].index,29);
  assert.ok(body.length < 8000);
});
