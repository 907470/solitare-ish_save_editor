// Usage: node test/validate.js file.ld  -> structural checks on a (possibly edited) save
const fs = require('fs'), N = require('../nrbf.js');
const u8 = new Uint8Array(fs.readFileSync(process.argv[2])); const d = N.parse(u8);
const defined = new Set(), meta = new Set(); const errs = [];
(function walk(list) { list.forEach(r => {
  if (!r || r.prim) return;
  if (r.id !== undefined && r.t !== 12) { if (defined.has(r.id)) errs.push('duplicate id ' + r.id); defined.add(r.id); }
  if (r.t === 5 || r.t === 4) meta.add(r.id);
  if (r.t === 1 && !meta.has(r.metaId) && !defined.has(r.metaId)) errs.push('ClassWithId ' + r.id + ' uses undefined metadata ' + r.metaId);
  if (r.t === 1) meta.add(r.id);
  if (r.values) walk(r.values); if (r.elems) walk(r.elems);
}); })(d.records);
(function refs(list) { list.forEach(r => { if (!r || r.prim) return; if (r.t === 9 && !defined.has(r.ref)) errs.push('dangling ref ' + r.ref); if (r.values) refs(r.values); if (r.elems) refs(r.elems); }); })(d.records);
const back = Buffer.from(N.write(d)); if (Buffer.compare(back, Buffer.from(u8))) errs.push('re-encode differs');
console.log(errs.length ? 'FAIL\n' + errs.slice(0, 10).join('\n') : 'OK: ' + defined.size + ' objects, refs resolve, metadata defined, re-encodes identically');
process.exit(errs.length ? 1 : 0);
