import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Exercise the modal's actual save handler without mounting unrelated settings tabs.
const source = await readFile(new URL('../app/staff/settings/page.tsx', import.meta.url), 'utf8');
const file = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const modal = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'SubmissionPeriodModal');
const save = modal.body.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'save');
const compiled = ts.transpileModule(save.getText(file), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const calendar = file.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'submissionPeriodCalendarMonth');
const calendarCompiled = ts.transpileModule(calendar.getText(file), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;
const calendarMonth = new Function(`${calendarCompiled}; return submissionPeriodCalendarMonth;`)();
const runSave = new Function('api', 'draft', 'termId', 'setSaving', 'setError', 'onSaved', 'initial = null', `${calendarCompiled}; ${compiled}; return save();`);
const termId = '11111111-1111-4111-8111-111111111111';
const draft = {
  id: '', term_id: termId, year_month: '2569-12',
  starts_on: '2026-12-01', due_date: '2026-12-31', label: 'ธันวาคม 2569',
  remind_days_before: 3, is_closed: false,
};

for (const id of ['', '22222222-2222-4222-8222-222222222222']) {
  test(id ? 'editing preserves the existing period UUID' : 'manual creation omits the empty UUID and preserves entered values', async () => {
    const requests = [], saving = [], errors = [];
    let saved = 0;
    await runSave({ post: async (path, body) => requests.push({ path, body: JSON.parse(JSON.stringify(body)) }) },
      { ...draft, id }, termId, value => saving.push(value), value => errors.push(value), () => saved++);
    const { id: unused, ...fields } = draft;
    assert.deepEqual(requests, [{ path: '/submission-periods', body: { ...fields, ...(id ? { id } : {}) } }]);
    assert.equal(saved, 1);
    assert.deepEqual(saving, [true, false]);
    assert.deepEqual(errors, [null]);
  });
}

test('API failure keeps the modal open with an error and enables retry', async () => {
  const saving = [], errors = [];
  let saved = false;
  await runSave({ post: async () => { throw new Error('บันทึกไม่สำเร็จ'); } }, draft, termId,
    value => saving.push(value), value => errors.push(value), () => { saved = true; });
  assert.equal(saved, false);
  assert.deepEqual(errors, [null, 'บันทึกไม่สำเร็จ']);
  assert.deepEqual(saving, [true, false]);
});

test('calendar display follows the academic year rollover, including all months in the report', () => {
  for (const [key, want] of [
    ['2569-11', '2569-11'], ['2569-12', '2569-12'],
    ['2569-01', '2570-01'], ['2569-02', '2570-02'], ['2569-03', '2570-03'],
    ['2569-05', '2570-05'], ['2569-06', '2569-06'], ['', ''], ['2569-13', '2569-13'],
  ]) assert.equal(calendarMonth(key), want);
});

test('January create, reload, edit and reload keeps 2570-01 visible and preserves the finance key', async () => {
  const january = { ...draft, year_month: '2570-01', starts_on: '2027-01-01', due_date: '2027-01-31', label: 'มกราคม 2570' };
  const requests = [];
  const api = { post: async (path, body) => requests.push(body) };
  await runSave(api, january, termId, () => {}, () => {}, () => {});
  assert.equal(requests[0].year_month, '2570-01');
  // The API normalizes a calendar month to its academic finance key.
  const stored = { ...january, id: '22222222-2222-4222-8222-222222222222', year_month: '2569-01' };
  const initializer = modal.body.statements.find(node => ts.isVariableStatement(node) && node.getText(file).includes('[draft, setDraft]'));
  const initialCompiled = ts.transpileModule(initializer.getText(file), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const reopen = new Function('initial', 'termId', 'useState', `${calendarCompiled}; ${initialCompiled}; return draft;`);
  const edited = reopen(stored, termId, value => [value, () => {}]);
  assert.equal(edited.year_month, '2570-01');
  // A signing window in another month must also remain editable.
  edited.starts_on = '2027-02-01';
  edited.due_date = '2027-02-28';
  await runSave(api, edited, termId, () => {}, () => {}, () => {}, stored);
  assert.equal(requests[1].year_month, '2569-01');
  assert.equal(reopen(requests[1], termId, value => [value, () => {}]).year_month, '2570-01');
  assert.equal(calendarMonth(requests[1].year_month), '2570-01');
});

test('editing to a different calendar month sends the entered value for API validation', async () => {
  let saved;
  const initial = { ...draft, year_month: '2569-01' };
  await runSave({ post: async (path, body) => { saved = body; } },
    { ...initial, year_month: '2570-02', starts_on: '2027-02-01', due_date: '2027-02-28' },
    termId, () => {}, () => {}, () => {}, initial);
  assert.equal(saved.year_month, '2570-02');
});
