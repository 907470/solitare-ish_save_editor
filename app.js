(function () {
  'use strict';
  const { parse, write, R, P, B } = NRBF;
  const $ = s => document.querySelector(s);

  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const k in (attrs || {})) {
      if (k === 'class') e.className = attrs[k];
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    kids.flat().forEach(c => { if (c != null) e.append(c.nodeType ? c : document.createTextNode(c)); });
    return e;
  }

  let original = null, fileName = 'save.ld', doc = null, root = null, edits = 0, refCount = null;
  let tab = 'overview';

  /* ---------- graph helpers ---------- */
  const resolve = it => (it && it.t === R.MemberRef) ? doc.objects.get(it.ref) : it;
  const isClass = o => o && (o.t === R.ClassTyped || o.t === R.SysClassTyped || o.t === R.ClassWithId);
  const shortName = n => {
    const m = /List`1\[\[([^,\]]+)/.exec(n);
    if (m) return 'List<' + m[1].split('.').pop() + '>';
    return n.split(',')[0].split('.').pop();
  };
  const isList = o => isClass(o) && o.meta.name.startsWith('System.Collections.Generic.List`1');

  // Expand a class record's values into named member slots.
  function members(o) {
    const out = []; let i = 0;
    o.values.forEach((v, vi) => {
      if (v.t === R.Null256 || v.t === R.NullMulti) {
        for (let k = 0; k < v.count; k++) out.push({ name: o.meta.names[i++], nul: true });
      } else { out.push({ name: o.meta.names[i], item: v, arr: o.values, vi }); i++; }
    });
    return out;
  }
  const member = (o, name) => o && isClass(o) ? members(o).find(m => m.name === name) : null;
  const getObj = (o, name) => { const m = member(o, name); return m && m.item ? resolve(m.item) : null; };
  const path = (o, p) => p.split('.').reduce((a, k) => a && getObj(a, k), o);

  function listSlots(list) {
    const size = member(list, '_size').item.v;
    const itemsM = member(list, '_items');
    const arr = itemsM && itemsM.item ? resolve(itemsM.item) : null;
    if (!arr) return [];
    if (arr.t === R.ArrPrim) return arr.vals.slice(0, size).map((v, i) => ({ prim: true, pt: arr.pt, arr: arr.vals, i }));
    const slots = [];
    arr.elems.forEach((e, ei) => {
      if (e.t === R.Null256 || e.t === R.NullMulti) { for (let k = 0; k < e.count; k++) slots.push({ nul: true }); }
      else slots.push({ item: e, arr: arr.elems, vi: ei });
    });
    return slots.slice(0, size);
  }

  function countRefs() {
    refCount = new Map();
    const bump = it => { if (it && it.t === R.MemberRef) refCount.set(it.ref, (refCount.get(it.ref) || 0) + 1); };
    doc.records.forEach(function walk(r) {
      if (r.values) r.values.forEach(v => { bump(v); if (!v.prim && v.t !== R.MemberRef) walk(v); });
      if (r.elems) r.elems.forEach(v => { bump(v); if (!v.prim && v.t !== R.MemberRef) walk(v); });
    });
  }
  let maxId = 0;
  function computeMaxId() { maxId = Math.max(0, ...doc.objects.keys()); }

  /* ---------- value editors ---------- */
  const INT = { [P.Byte]: [0, 255], [P.SByte]: [-128, 127], [P.Int16]: [-32768, 32767], [P.UInt16]: [0, 65535],
    [P.Int32]: [-2147483648, 2147483647], [P.UInt32]: [0, 4294967295] };
  const BIG = { [P.Int64]: [-(2n ** 63n), 2n ** 63n - 1n], [P.UInt64]: [0n, 2n ** 64n - 1n] };

  function changed() { edits++; updateStatus(); }

  // generic primitive editor on a getter/setter pair
  function primEditor(pt, get, set) {
    const orig = get();
    const mark = (inp, v) => inp.classList.toggle('chg', String(v) !== String(orig));
    if (pt === P.Bool) {
      const c = el('input', { type: 'checkbox' }); c.checked = !!orig;
      c.addEventListener('change', () => { set(c.checked); changed(); });
      return c;
    }
    if (INT[pt]) {
      const [lo, hi] = INT[pt];
      const i = el('input', { type: 'number', min: lo, max: hi, step: 1, value: orig });
      i.addEventListener('change', () => {
        let v = Math.trunc(Number(i.value)); if (!Number.isFinite(v)) v = orig;
        v = Math.min(hi, Math.max(lo, v)); i.value = v; set(v); mark(i, v); changed();
      });
      return i;
    }
    const i = el('input', { type: 'text', value: String(orig), spellcheck: 'false' });
    i.addEventListener('change', () => {
      try {
        let v;
        if (BIG[pt] || pt === P.TimeSpan || pt === P.DateTime) {
          v = BigInt(i.value.trim());
          const r = BIG[pt]; if (r && (v < r[0] || v > r[1])) throw new Error('range');
        } else if (pt === P.Double || pt === P.Single) {
          v = Number(i.value); if (i.value.trim() === '' || Number.isNaN(v)) throw new Error('nan');
        } else if (pt === P.Char) { v = [...i.value][0]; if (!v) throw new Error('empty'); }
        else v = i.value;
        set(v); mark(i, v); changed();
      } catch (e) { i.value = String(get()); }
    });
    return i;
  }

  function stringEditor(slot) {
    const cur = resolve(slot.item);
    const shared = cur && (refCount.get(cur.id) || 0) > (slot.item.t === R.MemberRef ? 1 : 0);
    const orig = cur.v;
    const i = el('input', { type: 'text', value: cur.v, spellcheck: 'false' });
    i.addEventListener('change', () => {
      let rec = resolve(slot.item);
      if (slot.item.t === R.MemberRef && (refCount.get(rec.id) || 0) > 1) {
        // slot points at a shared string: give this slot its own copy so others are untouched
        rec = { t: R.String, id: ++maxId, v: i.value };
        slot.arr[slot.vi] = rec; slot.item = rec; doc.objects.set(rec.id, rec);
      } else rec.v = i.value;
      i.classList.toggle('chg', i.value !== orig); changed();
    });
    const wrap = el('div', {}, i);
    if (shared) wrap.append(el('div', { class: 'note warn' }, 'Shared string: also used elsewhere in the file; editing changes all uses.'));
    return wrap;
  }

  /* ---------- LargeNumber ---------- */
  const SUF = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  const fmtLN = (c, m) => (Number.isFinite(c) ? String(+c.toPrecision(7)) : c) + (m < SUF.length ? (SUF[m] ? ' ' + SUF[m] : '') : ' ×1000^' + m);
  function parseLN(s) {
    s = s.trim().replace(/,/g, '');
    const m = /^(-?[\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)$/i.exec(s); if (!m) return null;
    let x = Number(m[1]); if (Number.isNaN(x)) return null;
    if (m[2]) { const k = SUF.findIndex(q => q.toLowerCase() === m[2].toLowerCase()); if (k < 1) return null; x *= Math.pow(1000, k); }
    if (x === 0) return { c: 0, m: 0 };
    let mag = Math.max(0, Math.floor(Math.log10(Math.abs(x)) / 3));
    return { c: x / Math.pow(1000, mag), m: mag };
  }
  function largeNumberEditor(o) {
    const cm = member(o, 'coefficient').item, mm = member(o, 'magnitude').item;
    const o0 = [cm.v, mm.v];
    const cI = primEditor(P.Double, () => cm.v, v => { cm.v = v; upd(); });
    const mI = primEditor(mm.pt, () => mm.v, v => { mm.v = v; upd(); });
    const val = el('span', { class: 'val' });
    const quick = el('input', { type: 'text', placeholder: 'set e.g. 5M or 1e9', style: 'width:150px' });
    function upd() { val.textContent = '= ' + fmtLN(cm.v, mm.v); }
    quick.addEventListener('change', () => {
      const r = parseLN(quick.value); if (!r) return;
      cm.v = r.c; mm.v = r.m; cI.value = r.c; mI.value = r.m; cI.classList.add('chg'); mI.classList.add('chg');
      quick.value = ''; upd(); changed();
    });
    upd();
    return el('div', { class: 'ln' }, cI, el('span', { class: 'val' }, '×1000^'), mI, val, quick);
  }

  /* ---------- generic field / object rendering ---------- */
  const isLN = o => isClass(o) && o.meta.name === 'LargeNumbers.LargeNumber';
  const isEnum = o => isClass(o) && o.meta.names.length === 1 && o.meta.names[0] === 'value__';

  function fieldEditor(m) {   // m: member slot (non-null, non-class-handled-by-tree)
    const it = m.item;
    if (it.prim) return primEditor(it.pt, () => it.v, v => { it.v = v; });
    const o = resolve(it);
    if (!o) return el('span', { class: 'note' }, '(unresolved reference)');
    if (o.t === R.String) return stringEditor(m);
    if (isLN(o)) return largeNumberEditor(o);
    if (isEnum(o)) { const v = o.values[0]; return primEditor(v.pt, () => v.v, x => { v.v = x; }); }
    return null;
  }

  function summary(o) {
    if (!isClass(o)) return '';
    if (isList(o)) return '';
    const bits = [];
    for (const m of members(o)) {
      if (bits.length >= 4) break;
      if (m.nul) continue;
      const r = m.item.prim ? m.item : resolve(m.item);
      if (m.item.prim) bits.push(m.name + '=' + m.item.v);
      else if (r && isEnum(r)) bits.push(m.name + '=' + r.values[0].v);
      else if (r && isLN(r)) bits.push(m.name + '=' + fmtLN(member(r, 'coefficient').item.v, member(r, 'magnitude').item.v));
      else if (r && r.t === R.String && r.v) bits.push(m.name + '="' + r.v.slice(0, 24) + '"');
    }
    return bits.join('  ');
  }

  function renderObject(o, depth) {
    const box = el('div');
    if (isList(o)) {
      const slots = listSlots(o);
      box.append(el('div', { class: 'note' }, slots.length + ' item(s). Adding or removing list entries isn’t supported; edit values only.'));
      slots.forEach((s, i) => {
        if (s.nul) { box.append(el('div', { class: 'note' }, '#' + i + ': null')); return; }
        if (s.prim) { box.append(el('div', { class: 'rowf' }, el('label', {}, '#' + i), primEditor(s.pt, () => s.arr[s.i], v => { s.arr[s.i] = v; }))); return; }
        const r = resolve(s.item);
        if (!r) return;
        const ed = fieldEditor({ item: s.item, arr: s.arr, vi: s.vi });
        if (ed) box.append(el('div', { class: 'rowf' }, el('label', {}, '#' + i), ed));
        else box.append(lazyDetails('#' + i + ' ' + shortName(r.meta ? r.meta.name : ''), summary(r), () => renderObject(r, depth + 1), false));
      });
      return box;
    }
    if (!isClass(o)) { box.append(el('div', { class: 'note' }, '(unsupported object)')); return box; }
    members(o).forEach(m => {
      if (m.nul) { box.append(el('div', { class: 'rowf' }, el('label', {}, m.name), el('span', { class: 'note' }, 'null'))); return; }
      const ed = fieldEditor(m);
      if (ed) { box.append(el('div', { class: 'rowf' }, el('label', {}, m.name), ed)); return; }
      const r = resolve(m.item);
      if (r && isClass(r)) box.append(lazyDetails(m.name, shortName(r.meta.name) + (isList(r) ? ' [' + member(r, '_size').item.v + ']' : ''), () => renderObject(r, depth + 1), depth < 0));
    });
    return box;
  }

  function lazyDetails(title, hint, build, open) {
    const d = el('details'); const s = el('summary', {}, title, el('span', { class: 't' }, hint || ''));
    d.append(s); let done = false;
    const fill = () => { if (!done) { done = true; d.append(build()); } };
    d.addEventListener('toggle', () => { if (d.open) fill(); });
    if (open) { d.open = true; fill(); }
    return d;
  }

  /* ---------- curated views ---------- */
  function fieldsCard(title, obj, names, note) {
    const g = el('div', { class: 'grid' });
    names.forEach(n => {
      const m = member(obj, n); if (!m || m.nul) return;
      const ed = fieldEditor(m); if (!ed) return;
      g.append(el('div', { class: 'f' }, el('label', {}, n), ed));
    });
    return el('div', { class: 'card' }, el('h2', {}, title), g, note ? el('p', { class: 'note' }, note) : null);
  }

  function viewOverview() {
    const v = el('div');
    const stats = getObj(root, 'stats'), meta = getObj(root, 'metadata'), run = getObj(root, 'savedSession');
    v.append(fieldsCard('Progress & totals', root, ['xpPoints', 'rankNumber', 'logInStreak', 'totalWins', 'runsPlayed', 'levelsPlayed', 'levelsLost',
      'totemTriggers', 'faceCardTriggers', 'colorSwapCount', 'increaseCardCount', 'decreaseCardCount', 'consumableCardCount', 'purchasedCardCount', 'solusCardsSold', 'totalSecondsPlayed']));
    if (stats) v.append(fieldsCard('Records', stats, ['mostMoney', 'bestRound', 'highestRound', 'bestWinStreak', 'currentWinStreak', 'totalRoundsPlayed', 'totalCardsScored',
      'totalSolitaires', 'totalRunsWon', 'mostMoneySpent', 'mostSolitaires', 'mostTotemTriggers', 'mostMoneyLeft', 'mostFaceCardsTriggers', 'fastestRunSeconds', 'mostPurchasesMade', 'biggestStack'],
      'Score-type values are stored as a coefficient and a power of 1000 (K, M, B…). This is inferred from the data, so test on a copy.'));
    if (run && member(root, 'hasSavedSession').item.v) v.append(fieldsCard('Run in progress', run, ['cash', 'drawCount', 'playCount', 'reRollCount', 'freeReRolls', 'skipBosses', 'addDraws', 'bossesDefeated', 'stackBonusMultiplier', 'matchBonusMultiplier', 'playScore'],
      'Applies to the run that was saved mid-game. Cards in the run are under the “All fields” tab.'));
    v.append(fieldsCard('Settings', root, ['vibrations', 'useZoom', 'tapToMatch', 'music', 'soundFX', 'skipTutorials', 'gameSpeed', 'useFastForward', 'highResNumbers', 'doHintPulse', 'limitShopItems', 'showStackBonus', 'hintSpeed']));
    if (meta) v.append(fieldsCard('Profile metadata', meta, ['profileName', 'totalRunsPlayed', 'numberOfDiscoveries', 'totalWins', 'totalSecondsPlayed', 'deviceModel']));
    return v;
  }

  const TYPE_FIELDS = ['consumableType', 'totemType', 'ruleCardType', 'wildCard', 'voucherType', 'packType'];
  function viewUnlocks() {
    const list = getObj(root, 'unlocks'); const v = el('div');
    if (!list) return el('p', {}, 'No unlock list found.');
    const slots = listSlots(list).filter(s => s.item);
    const enumVal = (o, n) => { const e = getObj(o, n); return e ? e.values[0] : null; };

    const sel = el('select', {}, el('option', { value: 1 }, '1'), el('option', { value: 2, selected: true }, '2'), el('option', { value: 3 }, '3'));
    const clr = el('input', { type: 'checkbox', checked: true });
    const bulk = el('div', { class: 'card' }, el('h2', {}, 'Bulk edit'),
      el('div', { class: 'ln' }, 'Set every entry’s status to ', sel, el('label', {}, clr, ' also clear “new” flag'),
        el('button', { onclick: () => { slots.forEach(s => { const o = resolve(s.item); enumVal(o, 'status').v = +sel.value; if (clr.checked) member(o, 'isNew').item.v = false; }); changed(); draw(); } }, 'Apply to all')),
      el('p', { class: 'note' }, 'Status meanings are not documented. In your file, 1 = most entries (and flagged “new”), 2 = the usual seen/owned state, 3 = a handful of entries. Try changing a few first and see what the game does.'));
    v.append(bulk);

    const t = el('table'); t.append(el('tr', {}, ['#', 'Kind', 'Card id', 'Status', 'New'].map(h => el('th', {}, h))));
    slots.forEach((s, i) => {
      const o = resolve(s.item);
      const ct = enumVal(o, 'cardType').v;
      let idTxt = '';
      for (const n of TYPE_FIELDS) { const e = enumVal(o, n); if (e && e.v) { idTxt = n.replace('Type', '') + ' ' + e.v; break; } }
      const st = enumVal(o, 'status'), nw = member(o, 'isNew').item;
      t.append(el('tr', {}, el('td', {}, i), el('td', {}, 'type ' + ct), el('td', {}, idTxt || '–'),
        el('td', {}, primEditor(st.pt, () => st.v, x => { st.v = x; })), el('td', {}, primEditor(nw.pt, () => nw.v, x => { nw.v = x; }))));
    });
    v.append(el('div', { class: 'card' }, el('h2', {}, slots.length + ' collection entries'), t));
    return v;
  }

  function viewDecks() {
    const v = el('div');
    const dp = getObj(root, 'deckProgress');
    if (dp) {
      const slots = listSlots(dp).filter(s => s.item);
      const t = el('table'); t.append(el('tr', {}, ['Deck id', 'Progress', 'Unlocked', 'New'].map(h => el('th', {}, h))));
      slots.forEach(s => {
        const o = resolve(s.item); const d = getObj(o, 'deck').values[0].v;
        const pr = member(o, 'progress').item, un = member(o, 'unlocked').item, nw = member(o, 'isNew').item;
        t.append(el('tr', {}, el('td', {}, d), el('td', {}, primEditor(pr.pt, () => pr.v, x => { pr.v = x; })),
          el('td', {}, primEditor(un.pt, () => un.v, x => { un.v = x; })), el('td', {}, primEditor(nw.pt, () => nw.v, x => { nw.v = x; }))));
      });
      v.append(el('div', { class: 'card' }, el('h2', {}, 'Deck progress'),
        el('button', { onclick: () => { slots.forEach(s => { const o = resolve(s.item); member(o, 'unlocked').item.v = true; }); changed(); draw(); } }, 'Unlock all listed decks'),
        el('p', { class: 'note' }, 'Only decks already present in the save are listed; this editor can’t add new entries.'), t));
    }
    const dr = getObj(root, 'deckRecords');
    if (dr) {
      const slots = listSlots(dr).filter(s => s.item);
      const t = el('table'); t.append(el('tr', {}, ['Deck', 'Difficulty', 'Best level', 'Best score'].map(h => el('th', {}, h))));
      slots.forEach(s => {
        const o = resolve(s.item); const lv = member(o, 'bestLevelReached').item;
        t.append(el('tr', {}, el('td', {}, getObj(o, 'deck').values[0].v), el('td', {}, getObj(o, 'difficulty').values[0].v),
          el('td', {}, primEditor(lv.pt, () => lv.v, x => { lv.v = x; })), el('td', {}, largeNumberEditor(getObj(o, 'bestScore')))));
      });
      v.append(el('div', { class: 'card' }, el('h2', {}, 'Deck records'), t));
    }
    return v;
  }

  function viewAchievements() {
    const list = getObj(root, 'achievementProgress'); if (!list) return el('p', {}, 'None.');
    const slots = listSlots(list).filter(s => s.item);
    const t = el('table'); t.append(el('tr', {}, ['ID', 'Count', 'Completed', 'Synced'].map(h => el('th', {}, h))));
    slots.forEach(s => {
      const o = resolve(s.item); const f = n => member(o, n).item;
      t.append(el('tr', {}, el('td', {}, getObj(o, 'achievementID').values[0].v),
        ...['achievedCount', 'completed', 'syncedWithGameCenter'].map(n => el('td', {}, primEditor(f(n).pt, () => f(n).v, x => { f(n).v = x; })))));
    });
    return el('div', { class: 'card' }, el('h2', {}, slots.length + ' achievements'), t,
      el('p', { class: 'note' }, 'Count is progress toward that achievement; the game decides each one’s target, so changing Completed alone may not match what it expects.'));
  }

  function viewRaw() {
    return el('div', { class: 'card' }, el('h2', {}, 'Every field in the file'), renderObject(root, -1));
  }

  /* ---------- run cards (edit / duplicate / remove) ---------- */
  const cardOpts = { sync: true, pts: true };
  const VAL = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const ptsFor = v => v === 1 ? 25 : v >= 13 ? 15 : v >= 11 ? 10 : 5;   // observed in the sample save

  const numRef = (o, name) => { const m = member(o, name); if (!m || !m.item) return null; const it = m.item; if (it.prim) return it; const r = resolve(it); return r && r.values ? r.values[0] : null; };

  function flatElems(arr) {
    const out = [];
    arr.elems.forEach(e => {
      if (e.t === R.Null256 || e.t === R.NullMulti) { for (let k = 0; k < e.count; k++) out.push({ t: R.Null }); }
      else out.push(e);
    });
    return out;
  }
  function packElems(arr, flat) {
    const out = []; let run = 0;
    const flush = () => { if (run === 1) out.push({ t: R.Null }); else if (run > 255) out.push({ t: R.NullMulti, count: run }); else if (run > 1) out.push({ t: R.Null256, count: run }); run = 0; };
    flat.forEach(e => { if (e.t === R.Null) run++; else { flush(); out.push(e); } });
    flush();
    arr.elems = out;
    if (arr.t === R.BinaryArray) arr.lengths = [flat.length]; else arr.len = flat.length;
  }

  function cloneVal(v) {
    if (v.prim) return { ...v };
    if (v.t === R.MemberRef) {
      const tgt = doc.objects.get(v.ref);
      if (tgt && isClass(tgt) && (refCount.get(tgt.id) || 0) === 1) return cloneObj(tgt);   // owned sub-object: copy it
      return { ...v };                                                                       // shared (e.g. strings): keep pointing at it
    }
    if (v.t === R.Null || v.t === R.Null256 || v.t === R.NullMulti) return { ...v };
    if (isClass(v) || v.t === R.String || v.t === R.ArrPrim) return cloneObj(v);
    throw new Error('Cannot copy record type ' + v.t);
  }
  function cloneObj(o) {
    const id = ++maxId; let n;
    if (isClass(o)) n = { t: R.ClassWithId, id, metaId: o.t === R.ClassWithId ? o.metaId : o.id, meta: o.meta, values: o.values.map(cloneVal) };
    else if (o.t === R.String) n = { t: R.String, id, v: o.v };
    else n = { t: R.ArrPrim, id, len: o.len, pt: o.pt, vals: o.vals.slice() };
    doc.objects.set(id, n);
    return n;
  }

  // structural edit of a List<GameCardSave>: kind 'dup' (copy of item idx, placed right after it) or 'del'
  function editCardList(list, kind, idx) {
    const arr = resolve(member(list, '_items').item);
    const sizeRef = member(list, '_size').item, verRef = member(list, '_version').item;
    const flat = flatElems(arr);
    const items = flat.slice(0, sizeRef.v), tail = flat.slice(sizeRef.v);
    if (kind === 'dup') {
      const src = resolve(items[idx]);
      const copy = cloneObj(src);
      doc.records.splice(doc.records.length - 1, 0, copy);          // define it before MessageEnd
      refCount.set(copy.id, 1);
      items.splice(idx + 1, 0, { t: R.MemberRef, ref: copy.id });
      if (tail.length) tail.pop(); else for (let k = 0; k < Math.max(3, items.length); k++) tail.push({ t: R.Null });
    } else {
      items.splice(idx, 1); tail.push({ t: R.Null });
    }
    sizeRef.v = items.length; verRef.v++;
    packElems(arr, items.concat(tail));
    computeMaxId(); changed(); draw();
  }

  function viewCards() {
    const run = getObj(root, 'savedSession');
    if (!run || !member(root, 'hasSavedSession').item.v) return el('p', {}, 'No run in progress is saved in this file.');
    const lists = getObj(run, 'cardLists'); if (!lists) return el('p', {}, 'No card lists found.');
    const v = el('div');
    const syncC = el('input', { type: 'checkbox', checked: cardOpts.sync, onchange: e => { cardOpts.sync = e.target.checked; } });
    const ptsC = el('input', { type: 'checkbox', checked: cardOpts.pts, onchange: e => { cardOpts.pts = e.target.checked; } });
    v.append(el('div', { class: 'card' }, el('h2', {}, 'Cards in your current run'),
      el('p', { class: 'note' }, 'Change suit/value/flags per card, or copy (⧉) or remove (✕) a card. Area 1 (52 face-down cards) looks like your run deck; the other areas look like table, slot and pack areas. Which list the game rebuilds from is not documented, so if a change doesn’t show up, apply it to both.'),
      el('div', { class: 'ln' }, el('label', {}, syncC, ' also set the card’s original suit/value'), el('label', {}, ptsC, ' auto-update point value from rank (A=25, J/Q=10, K=15, else 5)'))));

    listSlots(lists).filter(s => s.item).forEach(s => {
      const cl = resolve(s.item); const cardsList = getObj(cl, 'cards');
      const area = numRef(cl, 'cardAreaType').v, order = member(cl, 'order').item.v;
      const slots = listSlots(cardsList).filter(x => x.item);
      const t = el('table'); t.append(el('tr', {}, ['#', 'Kind', 'Special id', 'Suit', 'Rank', 'Pts', 'Lvl', 'Face up', 'Scored', ''].map(h => el('th', {}, h))));
      slots.forEach((cs, i) => {
        const c = resolve(cs.item); const cd = getObj(c, 'cardData');
        const ct = numRef(c, 'cardType');
        const g = (o, n) => numRef(o, n);
        const ed = r => primEditor(r.pt, () => r.v, x => { r.v = x; });
        let idCell = '–';
        for (const n of TYPE_FIELDS) { const r = g(c, n); if (r && r.v) { idCell = el('span', { class: 'ln' }, n.replace('Type', '') + ' ', ed(r)); break; } }
        let suitCell = '–', rankCell = '–'; const pts = g(c, 'pointValue'); const ptsI = ed(pts);
        if (ct.v === 1 && cd) {
          const su = g(cd, 'suit'), ra = g(cd, 'value'), isu = g(cd, 'initSuit'), ira = g(cd, 'initValue');
          suitCell = primEditor(su.pt, () => su.v, x => { su.v = x; if (cardOpts.sync && isu) isu.v = x; });
          const lab = el('span', { class: 'val' }, VAL[ra.v] || '');
          const rI = primEditor(ra.pt, () => ra.v, x => { ra.v = x; lab.textContent = VAL[x] || ''; if (cardOpts.sync && ira) ira.v = x; if (cardOpts.pts) { pts.v = ptsFor(x); ptsI.value = pts.v; } });
          rankCell = el('span', { class: 'ln' }, rI, lab);
        }
        t.append(el('tr', {}, el('td', {}, i), el('td', {}, ct.v), el('td', {}, idCell), el('td', {}, suitCell), el('td', {}, rankCell), el('td', {}, ptsI),
          el('td', {}, ed(g(c, 'level'))), el('td', {}, ed(g(c, 'faceUp'))), el('td', {}, ed(g(c, 'timesScored'))),
          el('td', {}, el('button', { title: 'Copy this card', onclick: () => editCardList(cardsList, 'dup', i) }, '⧉'),
            el('button', { title: 'Remove this card', onclick: () => { if (confirm('Remove card #' + i + ' from this list?')) editCardList(cardsList, 'del', i); } }, '✕'))));
      });
      v.append(el('details', { open: area === 1 }, el('summary', {}, 'Area ' + area + ' · slot ' + order, el('span', { class: 't' }, slots.length + ' card(s)')), el('div', { class: 'card' }, t)));
    });
    return v;
  }

  const TABS = [['overview', 'Overview', viewOverview], ['cards', 'Run cards', viewCards], ['unlocks', 'Collection', viewUnlocks], ['decks', 'Decks', viewDecks],
    ['ach', 'Achievements', viewAchievements], ['raw', 'All fields', viewRaw]];

  function draw() {
    const tabs = $('#tabs'); tabs.replaceChildren(...TABS.map(([k, label]) => el('button', { class: k === tab ? 'on' : '', onclick: () => { tab = k; draw(); } }, label)));
    const view = $('#view'); view.replaceChildren(TABS.find(t => t[0] === tab)[2]());
    updateStatus();
  }
  function updateStatus() { $('#status').textContent = edits ? 'Edited \u2013 download to keep your changes' : (roundTrip ? 'Loaded ✓ ' + roundTrip : ''); }

  /* ---------- load / save ---------- */
  let roundTrip = '';
  function load(u8, name) {
    try {
      original = u8; fileName = name;
      doc = parse(u8);
      root = doc.records.find(r => r.t === R.ClassTyped && /\.SaveData$/.test(r.meta.name));
      if (!root) throw new Error('This doesn’t look like a Solitaire(ish) save (no SaveData object).');
      const back = write(doc);
      roundTrip = back.length === u8.length && back.every((b, i) => b === u8[i]) ? 'file re-encodes byte-for-byte' : 'WARNING: re-encoding differs from the original; don’t trust output';
      edits = 0; countRefs(); computeMaxId();
      $('#app').classList.remove('hide'); draw();
    } catch (e) { alert('Couldn’t read that file: ' + e.message); console.error(e); }
  }

  const drop = $('#drop'), input = $('#file');
  const readFile = f => f.arrayBuffer().then(b => load(new Uint8Array(b), f.name));
  drop.addEventListener('click', () => input.click());
  drop.addEventListener('keydown', e => { if (e.key === 'Enter') input.click(); });
  input.addEventListener('change', () => input.files[0] && readFile(input.files[0]));
  ['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => e.dataTransfer.files[0] && readFile(e.dataTransfer.files[0]));
  $('#reset').addEventListener('click', () => { if (original && (!edits || confirm('Discard all edits?'))) load(original, fileName); });
  $('#dl').addEventListener('click', () => {
    const out = write(doc);
    const a = el('a', { href: URL.createObjectURL(new Blob([out], { type: 'application/octet-stream' })), download: fileName });
    document.body.append(a); a.click(); a.remove();
  });
})();
