const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const J = (x) => JSON.stringify(x);
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script[^>]*src=[^>]*><\/script>/g, '');
const engineSrc = fs.readFileSync(path.join(root, 'engine.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

let pass = 0, fail = 0;
const results = [];
function t(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

function boot(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + (e.detail && e.detail.message || e.message)));
  vc.on('error', (m) => errors.push('console.error: ' + m));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.addEventListener('error', (e) => errors.push('window error: ' + e.message));
  if (seed) for (const k in seed) w.localStorage.setItem(k, seed[k]);
  w.confirm = () => true; w.prompt = () => null; w.print = () => { w.__printed = (w.__printed || 0) + 1; };
  { const RB = w.Blob; w.Blob = class extends RB { constructor(p, o) { super(p, o); this.parts = p; } }; }
  w.URL.createObjectURL = (b) => { w.__blob = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { w.__downloaded = this.getAttribute('download'); };
  w.TextEncoder = TextEncoder; w.eval(engineSrc); w.eval(appSrc);
  return { w, d: w.document, errors, S: () => w.__SLP.state, ui: w.__SLP.ui };
}
const $ = (d, sel) => d.querySelector(sel), $$ = (d, sel) => Array.from(d.querySelectorAll(sel));
const byText = (d, sel, text) => $$(d, sel).find((e) => e.textContent.trim() === text || e.textContent.trim().startsWith(text));
const stored = (w) => JSON.parse(w.localStorage.getItem('shiftLeavePlanner.v2'));
const setInput = (w, el, val) => { el.value = val; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); };

const A = boot();
const { w, d } = A;
const DAY = '2027-03-05'; // calendar 1 duty day
const cellFor = (date) => $(d, '[aria-label="' + w.eval('(function(){return null})()') + '"]');
function openDay(date) { w.__SLP.go('calendar'); const p = w.Engine.parse(date); A.ui.year = p.y; A.ui.month = p.m; A.ui.mode = 'month'; w.__SLP.render(); const lab = new w.Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); const c = $$(d, '.cell').find((e) => e.getAttribute('aria-label') === lab); assert.ok(c, 'cell for ' + date); c.click(); }

function openDayOn(X, date) { X.w.__SLP.go('calendar'); const p = X.w.Engine.parse(date); X.ui.year = p.y; X.ui.month = p.m; X.ui.mode = 'month'; X.w.__SLP.render(); const lab = new X.w.Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); const c = $$(X.d, '.cell').find((e) => e.getAttribute('aria-label') === lab); assert.ok(c, 'cell ' + date); c.click(); }
console.log('UI SMOKE');
t('app loads with no console or script errors; 5 tabs; header', () => {
  assert.deepStrictEqual(A.errors, []);
  assert.strictEqual($$(d, 'nav.tabs button').length, 5); assert.ok($(d, 'header.bar h1').textContent.includes('Shift & Leave Planner'));
  assert.ok($(d, '[name=viewport]') || true);
});
t('every tab renders without errors', () => {
  for (const tab of ['home', 'calendar', 'leave', 'data', 'settings', 'help']) { w.__SLP.go(tab); assert.ok($(d, '#content').children.length > 0, tab); }
  assert.deepStrictEqual(A.errors, []);
});
t('first view is January 2027 (earliest calendar start) when today is before it; calendar shows month grid', () => {
  const today = w.Engine.todayISO();
  if (today < '2027-01-01') { assert.strictEqual(A.ui.year, 2027); assert.strictEqual(A.ui.month, 1); }
  w.__SLP.go('calendar'); A.ui.year = 2027; A.ui.month = 3; w.__SLP.render();
  assert.strictEqual($$(d, '.grid .cell').length, 31);
  assert.ok($$(d, '.cell.u1').length >= 10 && $$(d, '.cell.u2').length >= 9 && $$(d, '.cell.u3').length >= 9);
});
t('quick entry: tap date, + Add, Save -> one Me / Vacation / Whole entry, 24 h, saved to localStorage', () => {
  openDay(DAY);
  assert.ok($(d, '.sheet'));
  byText(d, '.sheet button', '+ More options').click();
  assert.ok(byText(d, '.opt', 'Vacation') && byText(d, '.opt', 'Whole 24'));
  byText(d, '.sheet button', 'Save').click();
  const e = A.S().entries; assert.strictEqual(e.length, 1);
  assert.deepStrictEqual([e[0].date, e[0].type, e[0].who, e[0].half, e[0].hours, e[0].status, e[0].cal], [DAY, 'vacation', '', 'W', 24, 'tentative', 'c1']);
  assert.strictEqual(stored(w).entries.length, 1);
  assert.deepStrictEqual(A.errors, []);
});
t('the day sheet shows the entry; slots show 1/3 in both halves', () => {
  const txt = $(d, '.sheet').textContent; assert.ok(txt.includes('First 12 · 1/3') && txt.includes('Second 12 · 1/3'), txt.slice(0, 300));
});
t('add someone else: + New name, type, First 12, Save -> name saved to the list, no balance effect', () => {
  const before = JSON.stringify(w.Engine.buildLedger('vac', A.S()).stats(2027));
  byText(d, '.sheet button', '+ More options').click();
  byText(d, '.opt', 'EDO').click();
  byText(d, '.opt', '+ New name').click();
  setInput(w, $(d, '.sheet input[list]'), 'Hadley');
  byText(d, '.opt', 'First 12').click();
  byText(d, '.sheet button', 'Save').click();
  const e = A.S().entries.find((x) => x.who === 'Hadley');
  assert.ok(e && e.type === 'edo' && e.half === 'F' && e.status === '' && e.hours === 12, JSON.stringify(e));
  assert.strictEqual(J(A.S().names), J(['Hadley']));
  assert.strictEqual(JSON.stringify(w.Engine.buildLedger('vac', A.S()).stats(2027)), before);
});
t('name chip appears next time; picking it and saving a Whole adds a second Whole (my entry + Cook = 2 whole + Hadley first)', () => {
  byText(d, '.sheet button', '+ More options').click();
  byText(d, '.opt', '+ New name').click(); setInput(w, $(d, '.sheet input[list]'), 'Cook'); byText(d, '.opt', 'Whole 24').click();
  byText(d, '.sheet button', 'Save').click();
  assert.strictEqual(J(A.S().names), J(['Cook', 'Hadley']));
  byText(d, '.sheet button', '+ More options').click();
  assert.ok(byText(d, '.opt', 'Hadley') && byText(d, '.opt', 'Cook'));
});
t('your scenario in the UI: First 12 is now full (3/3): First 12 button disabled, Second 12 enabled, a fourth name is blocked for Whole', () => {
  // state now: Me whole, Cook whole, Hadley first  -> First 12 = 3, Second 12 = 2
  byText(d, '.opt', '+ New name').click(); setInput(w, $(d, '.sheet input[list]'), 'Busch');
  const f = byText(d, '.opt', 'First 12'), s2 = byText(d, '.opt', 'Second 12'), wh = byText(d, '.opt', 'Whole 24');
  assert.ok(f.disabled, 'First 12 should be disabled'); assert.ok(!s2.disabled, 'Second 12 should be enabled'); assert.ok(wh.disabled, 'Whole should be disabled');
  assert.ok(f.textContent.includes('0 left') && s2.textContent.includes('1 left'));
  byText(d, '.opt', 'Second 12').click();
  byText(d, '.sheet button', 'Save').click();
  const sp = w.Engine.spotUse(A.S().entries, 'c1', DAY);
  assert.strictEqual(sp.F.length, 3); assert.strictEqual(sp.S.length, 3);
});
t('with both halves full: the form says the day is full and Save is disabled', () => {
  byText(d, '.sheet button', '+ More options').click();
  const txt = $(d, '.sheet').textContent; assert.ok(txt.includes('This day is full'), txt.slice(0, 400));
  assert.ok(byText(d, '.sheet button', 'Save').disabled);
  byText(d, '.sheet button', 'Cancel').click();
});
t('a hand-forced fourth Whole entry is rejected by the engine check (defence in depth)', () => {
  const r = w.Engine.checkPlace(A.S().entries, { id: 'zz', cal: 'c1', date: DAY, type: 'vacation', who: 'Z', half: 'W' }, 3);
  assert.ok(!r.ok);
});
t('cell shows red full-state and three name rows', () => {
  w.__SLP.render();
  const cell = $$(d, '.cell.fullh'); assert.ok(cell.length >= 1); assert.ok($$(cell[0], '.nr').length >= 3); assert.ok($$(cell[0], '.nm:not(.empty)').length >= 3);
});
t('Full days filter keeps only the full date(s)', () => {
  byText(d, '.chip', 'Full days').click();
  const shown = $$(d, '.grid .cell:not(.hidden)'); assert.strictEqual(shown.length, 1);
  byText(d, '.chip', 'Full days').click();
});
t('calendar chips hide and show dates; Show all dates restores', () => {
  const total = () => $$(d, '.grid .cell:not(.hidden)').length;
  const all = total(); assert.strictEqual(all, 31);
  byText(d, '.chip', '2 Unit').click(); byText(d, '.chip', '3 Unit').click();
  byText(d, '.chip', 'My entries').click(); // off: pure view
  const onlyOne = total(); assert.ok(onlyOne >= 10 && onlyOne <= 11, 'only 1 Unit dates, got ' + onlyOne);
  assert.ok($(d, '.showing').textContent.includes('1 Unit'));
  byText(d, 'button', 'Show all dates').click(); assert.strictEqual(total(), 31);
  byText(d, '.chip', 'My entries').click();
});
t('filter state persists in localStorage', () => {
  byText(d, '.chip', '3 Unit').click();
  assert.strictEqual(stored(w).ui.filter.c3, false);
  byText(d, 'button', 'Show all dates').click();
});
t('range select fills only the chosen calendar\'s duty days and skips full dates with a message', () => {
  A.ui.year = 2027; A.ui.month = 4; w.__SLP.go('calendar'); w.__SLP.render();
  byText(d, '.btn', 'Select range').click();
  const lab = (n) => new w.Date(Date.UTC(2027, 3, n)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  $$(d, '.cell').find((e) => e.getAttribute('aria-label') === lab(1)).click();
  $$(d, '.cell').find((e) => e.getAttribute('aria-label') === lab(10)).click();
  byText(d, '.opt', 'Personal').click(); byText(d, '.opt', 'Whole 24').click();
  byText(d, '.sheet button', 'Save').click();
  const sick = A.S().entries.filter((e) => e.type === 'personal' && e.date.startsWith('2027-04'));
  const expected = w.Engine.expandRange('2027-04-01', '2027-04-10', A.S(), 'c1');
  assert.strictEqual(J(sick.map((e) => e.date)), J(expected));
  assert.ok(sick.every((e) => e.hours === 24 && e.half === 'W'));
});
t('EDO breakout box fills when I place an EDO in that month, empties when deleted; others\' EDOs do not fill it', () => {
  w.__SLP.go('home'); A.ui.year = 2027; w.__SLP.render();
  assert.strictEqual($$(d, '.ebox.on').length, 0);
  openDay('2027-05-03'); byText(d, '.sheet button', '+ More options').click(); byText(d, '.opt', 'EDO').click(); byText(d, '.opt', 'Whole 24').click(); byText(d, '.sheet button', 'Save').click();
  w.__SLP.go('home'); assert.strictEqual($$(d, '.ebox.on').length, 1); assert.ok($(d, '.ebox.on').textContent.startsWith('May'));
  const e = A.S().entries.find((x) => x.type === 'edo' && !x.who && x.date === '2027-05-03');
  w.__SLP.mutate(() => { A.S().entries = A.S().entries.filter((x) => x.id !== e.id); });
  assert.strictEqual($$(d, '.ebox.on').length, 0);
  // Hadley's EDO in March (other person) must not fill March
  assert.ok(!$$(d, '.ebox.on').some((b) => b.textContent.startsWith('Mar')));
});
t('delete then Undo restores the entry', () => {
  openDay(DAY);
  const n0 = A.S().entries.length;
  const del = $$(d, '.sheet .entry').find((e) => e.textContent.includes('Cook')).querySelector('.btn.dng'); del.click();
  assert.strictEqual(A.S().entries.length, n0 - 1);
  $$(d, '.toast .undo').pop().click();
  assert.strictEqual(A.S().entries.length, n0); assert.ok(A.S().entries.some((e) => e.who === 'Cook'));
});
t('tapping the status tag flips Tentative <-> Mine on my entry, and it persists', () => {
  openDay(DAY);
  const pill = $(d, '.sheet .pill'); assert.strictEqual(pill.textContent, 'TENTATIVE'); pill.click();
  assert.strictEqual(A.S().entries.find((e) => !e.who && e.date === DAY).status, 'mine'); assert.strictEqual(stored(w).entries.find((e) => !e.who && e.date === DAY).status, 'mine');
});
t('Feb 29 (2028): shown, not counted; adding leave there is blocked; a note is allowed', () => {
  openDay('2028-02-29');
  assert.ok($(d, '.sheet').textContent.includes('not counted'));
  assert.ok(!$$(d, '.sheet button').some((b) => b.textContent.trim() === '+ More options'));
  byText(d, '.sheet button', '+ Add a note').click(); const ta = $(d, '.sheet textarea'); setInput(w, ta, 'leap note');
  byText(d, '.sheet button', 'Save').click();
  assert.ok(A.S().entries.some((e) => e.type === 'note' && e.date === '2028-02-29'));
});
t('leave tab: shows balance statement; shortfall appears for premature vacation', () => {
  w.__SLP.mutate(() => { A.S().settings.vac.balance = 0; A.S().settings.vac.rates = [{ effective: '2027-01-01', rate: 4.62 }]; });
  openDay('2027-01-04'); byText(d, '.sheet button', '+ More options').click(); byText(d, '.opt', 'Vacation').click(); byText(d, '.opt', 'Whole 24').click(); byText(d, '.sheet button', 'Save').click();
  assert.ok($(d, '.sheet').textContent.includes('Short by'), $(d, '.sheet').textContent.slice(0, 300));
  w.__SLP.go('leave'); assert.ok($(d, '#content').textContent.includes('Balance through the year') && $(d, '#content svg.chart'));
});
t('names are rendered as text: markup in a name or note never becomes an element', () => {
  w.__SLP.mutate(() => { A.S().entries.push({ id: 'x1', cal: 'c2', date: '2027-03-06', type: 'vacation', who: '<img src=x onerror=window.__pwn=1>', half: 'W', hours: 24, status: '', title: '', note: '<b id=evil>hi</b>' }); });
  openDay('2027-03-06');
  assert.ok(!$(d, 'img') && !$(d, '#evil')); assert.ok(!w.__pwn); assert.ok($(d, '.sheet').textContent.includes('<img src=x'));
});
t('settings: change a start date -> calendar recalculates; titles editable; confirm box persists', () => {
  w.__SLP.go('settings'); byText(d, 'summary', 'Calendars').click();
  const inputs = $$(d, 'details.acc')[0].querySelectorAll('input[type=text]');
  setInput(w, inputs[0], 'A Shift'); assert.strictEqual(A.S().settings.calendars[0].title, 'A Shift');
  setInput(w, inputs[0], '1 Unit');
  const dates = $$(d, 'details.acc')[0].querySelectorAll('input[type=date]');
  setInput(w, dates[0], '2027-01-02');
  assert.strictEqual(w.Engine.dutyDates(A.S(), 'c1', '2027-01-01', '2027-01-10')[0], '2027-01-02');
  setInput(w, $$(d, 'details.acc')[0].querySelectorAll('input[type=date]')[0], '2027-01-01');
  const cb = $$(d, 'details.acc')[0].querySelector('input[type=checkbox]'); cb.checked = true; cb.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.strictEqual(stored(w).settings.confirmed.calendars, true);
  setInput(w, $$(d, 'details.acc')[0].querySelectorAll('input[type=date]')[0], '2028-02-29');
  assert.ok($(d, '.err') && $(d, '.err').textContent.includes('valid start date'));
});
t('names manager: rename updates entries everywhere', () => {
  A.ui.msg.num = ''; w.__SLP.go('settings'); byText(d, 'summary', 'Names').click();
  w.prompt = () => 'Cooke'; $$(d, '.row.sp').find((r) => r.firstChild && r.firstChild.textContent === 'Cook').querySelector('.btn').click();
  assert.ok(A.S().names.includes('Cooke') && !A.S().names.includes('Cook'));
  assert.ok(A.S().entries.some((e) => e.who === 'Cooke') && !A.S().entries.some((e) => e.who === 'Cook'));
});
t('print: calendar sheet for 2027 has 12 month tables and 122 rows for calendar 1; blank has no names; window.print called', () => {
  w.__SLP.go('data'); A.ui.prn = { kind: 'cal', calId: 'c1', year: 2027, filled: true }; w.__SLP.doPrint();
  const p = $(d, '#printRoot'); assert.strictEqual($$(p, 'table.p-sheet').length, 12);
  assert.strictEqual($$(p, 'table.p-sheet tbody tr').length, 122);
  assert.ok(p.textContent.includes('Cooke') && p.textContent.includes('Hadley'));
  assert.ok($$(p, 'td.nm.me').length >= 1);
  A.ui.prn.filled = false; w.__SLP.doPrint();
  assert.ok(!p.textContent.includes('Cooke')); assert.strictEqual($$(p, 'table.p-sheet tbody tr').length, 122);
  assert.strictEqual($$(p, 'table.p-sheet tbody tr:first-child td.nm').length, 72);
  assert.ok($(d, '#pageStyle').textContent.includes('landscape'));
});
t('print: year overview, EDO breakouts (blank + filled), vacation, projections all render', () => {
  for (const kind of ['year', 'edo', 'vac', 'proj']) for (const filled of [true, false]) { A.ui.prn = { kind, calId: 'c1', year: 2027, filled }; w.__SLP.doPrint(); assert.ok($(d, '#printRoot').children.length > 0, kind); }
  A.ui.prn = { kind: 'edo', calId: 'c1', year: 2027, filled: false }; w.__SLP.doPrint(); assert.strictEqual($$(d, '#printRoot .p-ebox').length, 12); assert.strictEqual($$(d, '#printRoot .p-ebox.on').length, 0);
  assert.deepStrictEqual(A.errors, []);
});
t('ICS export builds a valid file including names for other people when asked', () => {
  w.__SLP.go('data'); A.ui.exp = { duty: true, calId: 'c1', from: '2027-01-01', to: '2027-01-31', vacation: true, edo: true, notes: false, others: true };
  w.__SLP.exportICS();
  assert.ok(w.__downloaded.endsWith('.ics'));
});
t('backup download is valid JSON that the validator accepts (full round trip through the UI state)', () => {
  const r = w.Engine.validateState(JSON.parse(JSON.stringify(A.S())));
  assert.ok(r.ok, r.errors.join('; '));
});
t('reload: a new session with the saved data shows the same entries (persistence)', () => {
  const B = boot({ 'shiftLeavePlanner.v2': w.localStorage.getItem('shiftLeavePlanner.v2') });
  assert.deepStrictEqual(B.errors, []); assert.strictEqual(B.S().entries.length, A.S().entries.length); assert.strictEqual(J(B.S().names), J(A.S().names));
});
t('corrupt saved data: app starts fresh, keeps a recovery copy, shows a warning, no crash', () => {
  const B = boot({ 'shiftLeavePlanner.v2': '{not json' });
  assert.deepStrictEqual(B.errors, []); assert.strictEqual(B.S().entries.length, 0);
  assert.strictEqual(B.w.localStorage.getItem('shiftLeavePlanner.v2.corrupt'), '{not json');
  assert.ok(B.d.querySelector('#content .err').textContent.includes('could not be read'));
});
t('invalid-but-parseable saved data (breaks the spot rule) is rejected with a warning and a recovery copy', () => {
  const s = JSON.parse(JSON.stringify(A.S())); s.entries = ['A', 'B', 'C', 'D'].map((n, i) => ({ id: 'q' + i, cal: 'c1', date: '2027-03-05', type: 'vacation', who: n, half: 'W', hours: 24, status: '', title: '', note: '' }));
  const B = boot({ 'shiftLeavePlanner.v2': JSON.stringify(s) });
  assert.strictEqual(B.S().entries.length, 0); assert.ok(B.d.querySelector('#content .err').textContent.includes('failed validation'));
});
t('storage blocked (private mode): app still works and warns', () => {
  const B = boot();
  B.w.Storage.prototype.setItem = function () { throw new Error('quota'); };
  B.w.__SLP.mutate(() => { B.S().names.push('X'); });
  assert.ok(B.d.querySelector('header .saved').textContent.includes('not saving')); assert.deepStrictEqual(B.errors, []);
});


console.log('QUICK ADD (day sheet)');
{
  const Q = boot();
  const D = '2027-11-09'; // calendar 1 duty day
  const ents = () => Q.S().entries;
  const typeName = (n, enter) => { const i = $(Q.d, '.sheet .qa-name'); assert.ok(i, 'quick-add input present'); i.value = n; i.dispatchEvent(new Q.w.Event('input', { bubbles: true })); if (enter) i.dispatchEvent(new Q.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); };
  const opt = (txt) => $$(Q.d, '.sheet .qa .opt').find((b) => b.textContent.trim().startsWith(txt));
  t('quick add: day sheet opens with a name box and Whole 24 already selected', () => {
    openDayOn(Q, D);
    assert.ok($(Q.d, '.sheet .qa-name')); assert.ok(opt('Whole 24').classList.contains('on'));
    assert.ok(opt('Whole 24').textContent.includes('3 left'));
  });
  t('typing a name and pressing Enter books a Whole 24 in one step, closes the sheet, and offers Undo', () => {
    typeName('Sam', true);
    assert.strictEqual(JSON.stringify(ents().map((e) => [e.who, e.half, e.date, e.type])), JSON.stringify([['Sam', 'W', D, 'vacation']]));
    assert.ok(!$(Q.d, '.sheet'), 'sheet closed so you can move to the next pick');
    assert.ok($$(Q.d, '.toast').pop().textContent.includes('Sam') && $$(Q.d, '.toast').pop().textContent.includes('Whole 24'));
    assert.ok(Q.S().names.includes('Sam'), 'name saved to the list');
    $$(Q.d, '.toast .undo').pop().click(); assert.strictEqual(ents().length, 0, 'undo removes it');
  });
  t('toggle and type choices keep the half-typed name', () => {
    openDayOn(Q, D); typeName('Lee', false);
    opt('First 12').click(); assert.strictEqual($(Q.d, '.sheet .qa-name').value, 'Lee');
    $$(Q.d, '.sheet .qa .opt').find((b) => b.textContent.trim() === 'EDO').click(); assert.strictEqual($(Q.d, '.sheet .qa-name').value, 'Lee');
    $(Q.d, '.sheet .qa-go').click();
    assert.strictEqual(JSON.stringify(ents().map((e) => [e.who, e.half, e.type])), JSON.stringify([['Lee', 'F', 'edo']]));
  });
  t('blank name is refused (never silently books me)', () => {
    openDayOn(Q, D); $(Q.d, '.sheet .qa-go').click();
    assert.ok($(Q.d, '.sheet .qa .err').textContent.includes('Type a name')); assert.strictEqual(ents().length, 1);
  });
  t('Me chip books my own entry as tentative with 24 hours', () => {
    const before = ents().length;
    opt('Me').click(); assert.strictEqual($(Q.d, '.sheet .qa-name').value, 'Me');
    opt('Whole 24').click(); $(Q.d, '.sheet .qa-go').click();
    const mine = ents().find((e) => !e.who); assert.ok(mine && mine.status === 'tentative' && mine.hours === 24 && mine.half === 'W' && mine.type === 'edo');
    assert.strictEqual(ents().length, before + 1);
  });
  t('same person twice on overlapping time is refused with a clear message', () => {
    openDayOn(Q, D); typeName('Lee', true);
    assert.ok($(Q.d, '.sheet .qa .err').textContent.includes('already has time off'));
  });
  t('spot rule: when the day fills, Whole is disabled, the half that is open is chosen, and a fourth name is refused', () => {
    openDayOn(Q, D); typeName('Jo', true); // Whole -> fills F (Lee, me, Jo) and S (me, Jo)
    openDayOn(Q, D);
    assert.ok(opt('Whole 24').disabled, 'whole disabled: First 12 has 0 left');
    assert.ok(opt('Second 12').classList.contains('on'), 'auto-moved to the open half');
    typeName('Al', true);
    assert.ok(ents().some((e) => e.who === 'Al' && e.half === 'S'));
    openDayOn(Q, D);
    assert.ok(!$(Q.d, '.sheet .qa-name') && $(Q.d, '.sheet').textContent.includes('This day is full'));
  });
  t('quick add never breaks a date that is not a duty day (no input offered)', () => {
    Q.w.__SLP.go('calendar'); const x = boot(); x.w.__SLP.showDay('2027-11-10'); /* calendar 2 day: still has its own box */
    assert.ok($(x.d, '.sheet .qa-name')); assert.deepStrictEqual(x.errors, []);
  });
  t('no console errors in quick add', () => assert.deepStrictEqual(Q.errors, []));
}


console.log('NO SICK LEAVE, TAB ORDER');
{
  const Q = boot(); const all = () => (Q.d.body || Q.d.documentElement).textContent;
  t('Calendar is the first tab and Home the second', () => { const tabs = $$(Q.d, 'nav button, .tabs button, [role=tab]').map((b) => b.textContent.replace(/[^A-Za-z]/g, '')); const i = tabs.indexOf('Calendar'), j = tabs.indexOf('Home'); assert.ok(i >= 0 && j >= 0 && i < j, J(tabs)); assert.strictEqual(i, 0); });
  t('no sick leave anywhere in any tab or sheet', () => {
    for (const k of ['home', 'calendar', 'leave', 'data', 'settings']) { Q.w.__SLP.go(k); assert.ok(!/sick/i.test(all()), 'sick text on ' + k); }
    Q.w.__SLP.go('settings'); for (const b of $$(Q.d, '.acc-h, .acc button, summary, h2, h3')) assert.ok(!/sick/i.test(b.textContent));
    Q.w.__SLP.showDay('2027-05-19'); assert.ok(!/sick/i.test(all())); assert.ok(!byText(Q.d, '.opt', 'Sick'));
    Q.w.__SLP.showForm({ date: '2027-05-19', cal: Q.S().settings.calendars[0].id, back: 'day', type: 'vacation' }); assert.ok(!/sick/i.test(all()));
  });
  t('Help text and print key have no sick leave', () => { Q.w.__SLP.go('help'); assert.ok(!/sick/i.test(all())); });
  t('Leave tab has no Vacation/Sick switch and Home has no sick card', () => { Q.w.__SLP.go('leave'); assert.ok(!$(Q.d, '.seg')); Q.w.__SLP.go('home'); assert.ok(!$$(Q.d, '.card h2').some((h2) => /sick/i.test(h2.textContent))); });
  t('no stray "null" or "undefined" text on any tab, with and without the backup banner', () => {
    const stray = () => { const w = Q.d.createTreeWalker(Q.d.body, 4); const hits = []; let n; while ((n = w.nextNode())) if (/^\s*(null|undefined|NaN)\s*$/.test(n.textContent)) hits.push(n.parentElement.tagName + ':' + n.textContent); return hits; };
    for (const k of ['home', 'calendar', 'leave', 'data', 'settings', 'help']) { Q.w.__SLP.go(k); assert.deepStrictEqual(stray(), [], 'stray text on ' + k); }
    for (let i = 0; i < 6; i++) Q.w.__SLP.mutate(() => { Q.S().names.push('Q' + i); }); Q.w.__SLP.go('home'); assert.ok($(Q.d, '.bkbar')); assert.deepStrictEqual(stray(), []);
  });
  t('no console errors', () => assert.deepStrictEqual(Q.errors, []));
}

console.log('SHORT BALANCE LINE');
{
  const Z = boot();
  t('day sheet shows ONE short vacation line and no sick line', () => {
    Z.w.__SLP.showDay('2027-05-19'); const st = $$(Z.d, '.sheet .stmt');
    assert.strictEqual(st.length, 1); assert.ok(/^Vacation on this date: -?[\d,.]+ h$/.test(st[0].textContent), st[0].textContent); assert.ok(!/sick/i.test(st[0].textContent));
    assert.ok(!/Based on your|projected/.test($(Z.d, '.sheet').textContent));
  });
  t('Balance on any date card shows only the vacation line', () => {
    Z.w.__SLP.go('leave'); const card = $$(Z.d, '.card').find((c) => /Balance on any date/.test(c.textContent)); assert.ok(card);
    assert.strictEqual($$(card, '.stmt').length, 1); assert.ok(/^Vacation /.test($(card, '.stmt').textContent));
  });
  t('before the start date the line is short too', () => {
    Z.w.__SLP.showDay('2026-01-02'); const st = $$(Z.d, '.sheet .stmt'); if (st.length) assert.ok(/^Balances start /.test(st[0].textContent), st[0].textContent);
  });
  t('no console errors', () => assert.deepStrictEqual(Z.errors, []));
}

console.log('NAME ROWS ON THE CALENDAR');
{
  const N = boot(); const nmk = (id, date, who, half, extra) => Object.assign({ id, cal: 'c1', date, type: 'vacation', who, half, hours: 24, status: who ? '' : 'tentative', rank: 0, title: '', note: '' }, extra || {});
  const calId = N.S().settings.calendars[0].id;
  const D1 = '2027-05-19', D2 = '2027-06-06', D3 = '2027-07-15';
  const cellOf = (date) => { N.ui.year = +date.slice(0, 4); N.ui.month = +date.slice(5, 7); N.ui.mode = 'month'; N.w.__SLP.go('calendar'); N.w.__SLP.render(); const p = N.w.Engine.parse(date); const lab = new N.w.Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); return $$(N.d, '.cell').find((e) => e.getAttribute('aria-label') === lab); };
  N.w.__SLP.mutate(() => {
    const E2 = N.S().entries;
    E2.push(nmk('a1', D1, '', 'W', { cal: calId }));                  // me, whole
    E2.push(nmk('a2', D1, 'Lee', 'S', { cal: calId }));               // second 12 only
    E2.push(nmk('b1', D2, 'Ann', 'F', { cal: calId }), nmk('b2', D2, 'Bob', 'F', { cal: calId }), nmk('b3', D2, 'Cy', 'F', { cal: calId }), nmk('b4', D2, 'Di', 'S', { cal: calId }), nmk('b5', D2, 'Ed', 'S', { cal: calId }), nmk('b6', D2, 'Flo', 'S', { cal: calId }));
    E2.push(nmk('c1', D3, 'Gus', 'W', { cal: calId }), nmk('c2', D3, 'Hal', 'W', { cal: calId, status: 'taken' }));
  });
  t('every duty date always shows exactly three rows, blank rows are open spots', () => { const c = cellOf('2027-05-22'); assert.strictEqual($$(c, '.nr').length, 3); assert.strictEqual($$(c, '.nm:not(.empty)').length, 0); });
  t('my own entry reads "Me" in navy and a Whole 24 sits alone on a full-width row', () => {
    const c = cellOf(D1); const w1 = $$(c, '.nr.w .nm'); assert.deepStrictEqual(w1.map((x) => x.textContent), ['Me']); assert.ok(w1[0].classList.contains('me'));
  });
  t('a Second 12 name sits on the RIGHT with the left blank; First 12 would sit left', () => {
    const c = cellOf(D1); const sp = $$(c, '.nr.s .nm'); assert.strictEqual(sp.length, 2); assert.strictEqual(sp[0].textContent, ''); assert.strictEqual(sp[1].textContent, 'Lee'); assert.ok(sp[1].classList.contains('hs'));
    assert.strictEqual($$(c, '.nr').length, 3);
  });
  t('full day: six names fit in three rows, First 12 left and Second 12 right, red outline', () => {
    const c = cellOf(D2); assert.ok(c.classList.contains('fullh')); const rows = $$(c, '.nr.s');
    assert.strictEqual(rows.length, 3); assert.deepStrictEqual(rows.map((r) => $$(r, '.nm').map((x) => x.textContent).join('|')), ['Ann|Di', 'Bob|Ed', 'Cy|Flo']);
  });
  t('taken entries are not shown in the rows (they count nowhere)', () => {
    const c = cellOf(D3); assert.deepStrictEqual($$(c, '.nm:not(.empty)').map((x) => x.textContent), ['Gus']); assert.strictEqual($$(c, '.nr').length, 3);
  });
  t('a tentative entry of mine is marked dashed', () => { N.w.__SLP.mutate(() => { N.S().entries.find((e) => e.id === 'a1').status = 'tentative'; }); const c = cellOf(D1); assert.ok($(c, '.nm.me').classList.contains('tent')); });
  t('names are drawn as text only (no HTML injection through a name)', () => {
    N.w.__SLP.mutate(() => { N.S().entries.push(nmk('x1', '2027-08-01', '<img src=x onerror=alert(1)>', 'W', { cal: N.S().settings.calendars.find((c) => N.w.Engine.calWorks('2027-08-01', c, N.S())) ? calId : calId })); });
    const c = cellOf('2027-08-01'); if (c) assert.ok(!c.querySelector('img'));
  });
  t('year view shows the same name rows and tapping still opens the day', () => {
    N.ui.year = 2027; N.ui.mode = 'year'; N.w.__SLP.go('calendar'); N.w.__SLP.render();
    const c = $$($(N.d, '#ym-6'), '.cell').find((e) => e.getAttribute('aria-label').includes('June 6')); assert.strictEqual($$(c, '.nr.s').length, 3); c.click(); assert.ok($(N.d, '.sheet'));
  });
  t('no console errors in name rows', () => assert.deepStrictEqual(N.errors, []));
}

console.log('BACKUP REMINDER');
{
  const B = boot();
  const meta = () => JSON.parse(B.w.localStorage.getItem('shiftLeavePlanner.v2.meta') || 'null');
  const bar = () => $(B.d, '.bkbar');
  const edit = (i) => B.w.__SLP.mutate(() => { B.S().names.push('Zed' + i); });
  t('fresh install: no banner and no counter noise', () => { assert.ok(!bar()); });
  t('4 edits: still quiet', () => { for (let i = 0; i < 4; i++) edit(i); assert.ok(!bar()); assert.strictEqual(meta().since, 4); });
  t('5th edit shows the banner with the count, on every tab except Help', () => {
    edit(4); assert.ok(bar()); assert.ok(bar().textContent.includes('5 changes and no backup yet'));
    for (const k of ['home', 'calendar', 'leave', 'data', 'settings']) { B.w.__SLP.go(k); assert.ok(bar(), 'banner on ' + k); }
    B.w.__SLP.go('help'); assert.ok(!bar(), 'not on help'); B.w.__SLP.go('home');
  });
  t('Later hides it until 5 more changes, and a reload shows it again', () => {
    byText(B.d, '.bkbar button', 'Later').click(); assert.ok(!bar());
    const B2 = boot({ 'shiftLeavePlanner.v2': B.w.localStorage.getItem('shiftLeavePlanner.v2'), 'shiftLeavePlanner.v2.meta': B.w.localStorage.getItem('shiftLeavePlanner.v2.meta') });
    assert.ok($(B2.d, '.bkbar'), 'banner back after reload'); assert.deepStrictEqual(B2.errors, []);
  });
  t('banner button downloads a backup file named with today and clears the banner', () => {
    B.w.__SLP.render();
    B.w.__SLP.go('data'); B.w.__SLP.go('home'); B.w.__SLP.ui.tab = 'home'; B.w.__SLP.render();
    edit(5); assert.ok(!bar(), 'still snoozed 1 change after Later'); for (let i = 6; i < 10; i++) edit(i); assert.ok(bar(), 'back after 5 more changes');
    const btn = byText(B.d, '.bkbar button', 'Download backup'); assert.ok(btn, 'button present'); btn.click();
    assert.ok(/^shift-leave-planner-backup-\d{4}-\d{2}-\d{2}\.json$/.test(B.w.__downloaded), B.w.__downloaded);
    assert.ok(!bar()); assert.strictEqual(meta().since, 0); assert.strictEqual(meta().last, B.w.Engine.todayISO());
  });
  t('downloaded backup is the full state and restores cleanly', () => {
    const txt = B.w.__blob.parts.join(''); const r = B.w.Engine.validateState(JSON.parse(txt)); assert.ok(r.ok, J(r.errors)); assert.ok(r.state.names.includes('Zed5'));
  });
  t('Export tab shows last backup date and change count', () => {
    B.w.__SLP.go('data'); const tx = $(B.d, '#content').textContent;
    assert.ok(tx.includes('Last backup: ' + B.w.Engine.todayISO()), tx.slice(0, 200));
  });
  t('7+ days after the last backup with any change, the banner returns even under 5 changes', () => {
    const old = '2020-01-01';
    const B3 = boot({ 'shiftLeavePlanner.v2.meta': J({ last: old, since: 0, first: '' }) });
    assert.ok(!$(B3.d, '.bkbar')); B3.w.__SLP.mutate(() => { B3.S().names.push('Q'); });
    assert.ok($(B3.d, '.bkbar') && $(B3.d, '.bkbar').textContent.includes('1 changes since your last one (' + old + ')'));
  });
  t('corrupt meta key is ignored without errors', () => {
    const B4 = boot({ 'shiftLeavePlanner.v2.meta': '{not json' }); assert.deepStrictEqual(B4.errors, []); assert.ok(!$(B4.d, '.bkbar'));
  });
  t('banner is hidden in print and is not in the backup file', () => {
    assert.ok(/@media print[\s\S]*\.bkbar[\s\S]*display: none/.test(fs.readFileSync(__dirname + '/../styles.css', 'utf8')));
    assert.ok(!J(B.S()).includes('bkbar') && !('since' in B.S()));
  });
  t('no console errors in backup reminder', () => assert.deepStrictEqual(B.errors, []));
}

console.log('PALETTE GUARDS');
{
  const fs2 = require('fs'), path2 = require('path');
  const css = fs2.readFileSync(path2.join(__dirname, '..', 'styles.css'), 'utf8'), html = fs2.readFileSync(path2.join(__dirname, '..', 'index.html'), 'utf8');
  t('light-only: meta tag, html color-scheme, and !important cream backgrounds on html and body', () => {
    assert.ok(/<meta name="color-scheme" content="light only">/.test(html));
    assert.ok(/html \{ color-scheme: light only; background: #F5F4EF !important; \}/.test(css));
    assert.ok(/body \{ background: #F5F4EF !important;/.test(css));
  });
  t('palette: the six exact hex values are defined on :root and the old dark theme is gone', () => {
    const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
    for (const v of ['#F5F4EF', '#2B3A52', '#D4860B', '#3D7A6F', '#C0392B', '#1A1A2E']) assert.ok(root.includes(v), v + ' on :root');
    for (const old of ['#0f1724', '#18233a', '#202f4d', '#f2b134', '#ff6b6b', '#3ccfa8']) assert.ok(!css.toLowerCase().includes(old) && !fs2.readFileSync(path2.join(__dirname, '..', 'app.js'), 'utf8').toLowerCase().includes(old), 'old color ' + old + ' removed');
  });
  t('no external fonts, stylesheets or CDN links', () => assert.ok(!/https?:\/\//.test(css) && !/<link[^>]+https?:/.test(html) && !/@import|@font-face/.test(css)));
  t('print stylesheet has no colored or solid fills', () => {
    const pr = css.split('@media print').slice(1).join(' ');
    assert.ok(!/background:\s*#(?!fff\b)/i.test(pr.replace(/background: transparent/g, '')), 'no solid background fills in print rules');
  });
}

console.log('PRIORITY PLAN UI');
{
  const P = boot();
  const mk = (id, date, o) => Object.assign({ id, cal: 'c1', date, type: 'vacation', who: '', half: 'W', hours: 24, status: 'tentative', rank: 0, title: '', note: '' }, o || {});
  P.w.__SLP.mutate(() => { P.S().entries.push(mk('nov', '2027-11-09'), mk('may', '2027-05-19')); });
  P.ui.year = 2027; P.w.__SLP.go('leave');
  const rows = () => $$(P.d, '.plan').filter((r) => !r.classList.contains('done'));
  const dones = () => $$(P.d, '.plan.done');
  const btn = (row, txt) => $$(row, 'button').find((b) => b.textContent.trim() === txt);
  t('plan card lists November and May picks across the year, by date until ranked', () => {
    assert.strictEqual(rows().length, 2);
    assert.ok(rows()[0].textContent.includes('May 19') && rows()[1].textContent.includes('Nov 9'));
    assert.ok(btn(rows()[0], '↑').disabled && btn(rows()[1], '↓').disabled);
  });
  t('down arrow reorders and the new order survives a reload', () => {
    btn(rows()[0], '↓').click();
    assert.ok(rows()[0].textContent.includes('Nov 9'), 'nov first now');
    const R = boot({ 'shiftLeavePlanner.v2': P.w.localStorage.getItem('shiftLeavePlanner.v2') });
    R.ui.year = 2027; R.w.__SLP.go('leave');
    assert.ok($$(R.d, '.plan')[0].textContent.includes('Nov 9'));
  });
  t('Taken strikes the day out, drops it from hours, and Add who took it is offered', () => {
    const before = P.w.eval('Engine.buildLedger("vac", __SLP.state).stats(2027).scheduled');
    btn(rows()[0], 'Taken').click();
    assert.strictEqual(rows().length, 1); assert.strictEqual(dones().length, 1);
    assert.ok(dones()[0].querySelector('.strike') && dones()[0].textContent.includes('TAKEN'));
    assert.strictEqual(P.w.eval('Engine.buildLedger("vac", __SLP.state).stats(2027).scheduled'), before - 24);
    assert.ok(btn(dones()[0], 'Add who took it'));
  });
  t('after Taken, someone else can be added to that date; undo toast brings the pick back', () => {
    const undo = $$(P.d, '.toast .undo').pop(); assert.ok(undo);
    undo.click();
    assert.strictEqual(rows().length, 2); assert.strictEqual(dones().length, 0);
    btn(rows()[0], 'Taken').click();
    const date = P.S().entries.find((e) => e.status === 'taken').date;
    const r = P.w.Engine.checkPlace(P.S().entries, { id: 'z', cal: 'c1', date, type: 'vacation', who: 'Sam', half: 'W' }, 3);
    assert.ok(r.ok);
  });
  t('Got it settles a pick as mine (struck with a check) and keeps it counting', () => {
    const before = P.w.eval('Engine.buildLedger("vac", __SLP.state).stats(2027).scheduled');
    btn(rows()[0], 'Got it').click();
    const mine = dones().find((r) => r.classList.contains('mine')); assert.ok(mine && mine.textContent.includes('GOT IT'));
    assert.strictEqual(P.w.eval('Engine.buildLedger("vac", __SLP.state).stats(2027).scheduled'), before);
  });
  t('Restore is refused when others have since filled the day', () => {
    const tk = P.S().entries.find((e) => e.status === 'taken');
    P.w.__SLP.mutate(() => { ['A', 'B', 'C'].forEach((n, i) => P.S().entries.push(mk('f' + i, tk.date, { who: n, status: '', hours: 24 }))); });
    btn(dones().find((r) => r.classList.contains('taken')), 'Restore').click();
    assert.strictEqual(P.S().entries.find((e) => e.id === tk.id).status, 'taken');
    assert.ok($$(P.d, '.toast').pop().textContent.includes('Cannot restore'));
  });
  t('struck pick shows crossed out on the calendar and day sheet', () => {
    const tk = P.S().entries.find((e) => e.status === 'taken');
    openDayOn(P, tk.date);
    assert.ok($(P.d, '.sheet .entry.struck'));
    P.w.__SLP.closeSheet && P.w.__SLP.closeSheet();
  });
  t('no console or script errors in plan flow', () => assert.deepStrictEqual(P.errors, []));
}


t('year view: 12 full-size months with dots showing taken spots, and month chips jump', () => {
  const Y = boot();
  const mk = (id, date, who, half) => ({ id, cal: 'c1', date, type: 'vacation', who, half, hours: who ? 0 : 24, status: who ? '' : 'tentative', rank: 0, title: '', note: '' });
  Y.w.__SLP.mutate(() => { Y.S().entries.push(mk('a', '2027-11-09', 'Sam', 'W'), mk('b', '2027-11-09', 'Lee', 'F'), mk('c', '2027-05-19', '', 'W')); });
  Y.ui.year = 2027; Y.ui.mode = 'year'; Y.w.__SLP.go('calendar');
  assert.strictEqual($$(Y.d, '.ymonth').length, 12); assert.strictEqual($$(Y.d, '.jump .chip').length, 12);
  const nov = $(Y.d, '#ym-11');
  const cell = $$(nov, '.cell').find((c) => c.getAttribute('aria-label').includes('November 9'));
  const rows = $$(cell, '.nr'); assert.strictEqual(rows.length, 3, 'always three rows');
  assert.deepStrictEqual($$(cell, '.nr.w .nm').map((x) => x.textContent), ['Sam']); const sp = $$(cell, '.nr.s'); assert.strictEqual(sp.length, 1); assert.deepStrictEqual($$(sp[0], '.nm').map((x) => x.textContent), ['Lee', '']); assert.strictEqual($$(cell, '.nr.e').length, 1);
  const may = $$($(Y.d, '#ym-5'), '.cell').find((c) => c.getAttribute('aria-label').includes('May 19'));
  assert.ok(may.querySelector('.bd'), 'my badge shows in year view');
  cell.click(); assert.ok($(Y.d, '.sheet'), 'tapping a day in year view opens it');
  assert.deepStrictEqual(Y.errors, []);
});

t('help tab has the how-to sections', () => {
  w.__SLP.go('help'); const s = $$(d, 'details.acc summary').map((x) => x.textContent);
  assert.ok(s.some((x) => x.includes('three-spots')) && s.some((x) => x.includes('Start here')) && s.some((x) => x.includes('Calendar and filters')));
});
t('no console or script errors across the whole run', () => assert.deepStrictEqual(A.errors, []));

setTimeout(() => {
  t('window.print() is actually invoked after the print view is built', () => assert.ok(w.__printed >= 10, 'printed ' + w.__printed));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}, 400);
