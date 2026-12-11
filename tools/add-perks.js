// Usage: node tools/add-perks.js in.ld out.ld [firstId-lastId]
// Adds one copy of each rule card ("perk") id in the range to the run's perk area (area 5),
// cloned from a perk card already in that area. Default range: 1-74 (Volume 1).
const fs = require('fs'), N = require('../nrbf.js');
const [inp, outp, range = '1-74'] = process.argv.slice(2);
if (!inp || !outp) { console.error('usage: node tools/add-perks.js in.ld out.ld [1-74]'); process.exit(2); }
const [lo, hi] = range.split('-').map(Number);
const { R } = N;
const doc = N.parse(new Uint8Array(fs.readFileSync(inp)));
const resolve = it => it && it.t === R.MemberRef ? doc.objects.get(it.ref) : it;
const isClass = o => o && (o.t === R.ClassTyped || o.t === R.SysClassTyped || o.t === R.ClassWithId);
function members(o) {
  const out = []; let i = 0;
  o.values.forEach(v => {
    if (v.t === R.Null256 || v.t === R.NullMulti) for (let k = 0; k < v.count; k++) out.push({ name: o.meta.names[i++], nul: true });
    else out.push({ name: o.meta.names[i++], item: v });
  });
  return out;
}
const member = (o, n) => members(o).find(m => m.name === n);
const getObj = (o, n) => { const m = member(o, n); return m && m.item ? resolve(m.item) : null; };
const enumRef = (o, n) => { const m = member(o, n).item; return m.prim ? m : resolve(m).values[0]; };

// reference counts (to know which sub-objects are owned by a single parent)
const refCount = new Map();
(function walk(list) { list.forEach(r => {
  if (!r || r.prim) return;
  if (r.t === R.MemberRef) refCount.set(r.ref, (refCount.get(r.ref) || 0) + 1);
  if (r.values) walk(r.values); if (r.elems) walk(r.elems);
}); })(doc.records);
let maxId = Math.max(...doc.objects.keys());

function cloneVal(v) {
  if (v.prim) return { ...v };
  if (v.t === R.MemberRef) {
    const tgt = doc.objects.get(v.ref);
    if (tgt && isClass(tgt) && (refCount.get(tgt.id) || 0) === 1) return cloneObj(tgt);
    return { ...v };
  }
  if (v.t === R.Null || v.t === R.Null256 || v.t === R.NullMulti) return { ...v };
  if (isClass(v) || v.t === R.String || v.t === R.ArrPrim) return cloneObj(v);
  throw new Error('cannot clone record type ' + v.t);
}
function cloneObj(o) {
  const id = ++maxId; let n;
  if (isClass(o)) n = { t: R.ClassWithId, id, metaId: o.t === R.ClassWithId ? o.metaId : o.id, meta: o.meta, values: o.values.map(cloneVal) };
  else if (o.t === R.String) n = { t: R.String, id, v: o.v };
  else n = { t: R.ArrPrim, id, len: o.len, pt: o.pt, vals: o.vals.slice() };
  doc.objects.set(id, n); return n;
}
const flat = arr => { const out = []; arr.elems.forEach(e => { if (e.t === R.Null256 || e.t === R.NullMulti) for (let k = 0; k < e.count; k++) out.push({ t: R.Null }); else out.push(e); }); return out; };
function pack(arr, f) {
  const out = []; let run = 0;
  const flush = () => { if (run === 1) out.push({ t: R.Null }); else if (run > 255) out.push({ t: R.NullMulti, count: run }); else if (run > 1) out.push({ t: R.Null256, count: run }); run = 0; };
  f.forEach(e => { if (e.t === R.Null) run++; else { flush(); out.push(e); } }); flush();
  arr.elems = out; if (arr.t === R.BinaryArray) arr.lengths = [f.length]; else arr.len = f.length;
}

const root = doc.records.find(r => r.t === R.ClassTyped && /\.SaveData$/.test(r.meta.name));
const run = getObj(root, 'savedSession');
const lists = getObj(run, 'cardLists');
const lsize = member(lists, '_size').item.v, larr = resolve(member(lists, '_items').item);
const areas = flat(larr).slice(0, lsize).map(resolve);
const perkList = areas.find(a => enumRef(a, 'cardAreaType').v === 5);
if (!perkList) throw new Error('no perk area (5) in this save');
const cards = getObj(perkList, 'cards');
const sizeRef = member(cards, '_size').item, verRef = member(cards, '_version').item, arr = resolve(member(cards, '_items').item);
const f = flat(arr); const items = f.slice(0, sizeRef.v), tail = f.slice(sizeRef.v);
const have = items.map(e => enumRef(resolve(e), 'ruleCardType').v);
// template: a plain perk (no accumulated value), else the first one
const tmpl = items.map(resolve).find(c => enumRef(c, 'ruleCardValue').v === 0 && enumRef(c, 'cardUses').v === 0) || resolve(items[0]);

let added = 0;
for (let id = lo; id <= hi; id++) {
  const copy = cloneObj(tmpl);
  enumRef(copy, 'ruleCardType').v = id;
  doc.records.splice(doc.records.length - 1, 0, copy);
  items.push({ t: R.MemberRef, ref: copy.id }); added++;
}
while (tail.length < 4) tail.push({ t: R.Null });
sizeRef.v = items.length; verRef.v += added;
pack(arr, items.concat(tail));
fs.writeFileSync(outp, Buffer.from(N.write(doc)));
console.log(`perk area before: ${have.length} cards (${have.join(',')})`);
console.log(`added ${added} (ids ${lo}-${hi}); perk area now ${items.length} cards`);
