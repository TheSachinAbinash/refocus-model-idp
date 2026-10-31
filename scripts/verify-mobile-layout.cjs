const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const result = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('apps/mobile/layout.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: result.exports });
const { activityMonth, moveActivityMonth, focusedScrollOffset } = result.exports;
const today = Date.UTC(2026, 9, 15);
for (const year of [2024, 2025, 2026]) for (let month = 0; month < 12; month++) {
  const value = activityMonth(Date.UTC(year, month, 15), today);
  const expected = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  assert.equal(value.days.length, expected);
  assert.equal(value.cells.filter(Boolean).length, expected);
  assert.equal(new Set(value.days).size, expected);
  assert.equal(value.cells.indexOf(value.days[0]), new Date(value.start).getUTCDay());
  assert.equal(value.cells.length % 7, 0);
  assert.equal(value.end, Date.UTC(year, month + 1, 1));
  assert.equal(value.days.at(-1), new Date(value.end - 86400000).toISOString().slice(0, 10));
}
assert.equal(activityMonth(Date.UTC(2024, 1, 1), today).days.length, 29);
assert.equal(activityMonth(Date.UTC(2026, 9, 1), today).to, today + 86400000);
assert.equal(activityMonth(Date.UTC(2026, 8, 1), today).to, Date.UTC(2026, 9, 1));
assert.equal(moveActivityMonth(Date.UTC(2026, 0, 1), -1), Date.UTC(2025, 11, 1));
assert.equal(moveActivityMonth(Date.UTC(2026, 11, 1), 1), Date.UTC(2027, 0, 1));
assert.equal(focusedScrollOffset(300, 600, 54, 0, 800, 400), 578);
assert.equal(focusedScrollOffset(300, 600, 54, 0, 340, 400), 638);
assert.equal(focusedScrollOffset(300, 250, 54, 0, 340, 400), 300);
assert.equal(focusedScrollOffset(300, 50, 54, 100, 300, 400), 234);
assert.equal(focusedScrollOffset(0, 0, 54, 0, 340, 400), 0);
console.log('PASS 36 month layouts, leap years, year navigation and month-only query boundaries');
console.log('PASS focused-field scrolling for keyboard overlay, resized viewport, visible field and top clipping');
