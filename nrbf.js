/*
 * nrbf.js - minimal, lossless reader/writer for the .NET BinaryFormatter
 * wire format (MS-NRBF). Records are kept in stream order so that
 * parse() -> write() reproduces the original bytes exactly.
 * Works in browsers and Node (UMD).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NRBF = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const R = { Header: 0, ClassWithId: 1, SysClass: 2, Class: 3, SysClassTyped: 4, ClassTyped: 5,
    String: 6, BinaryArray: 7, PrimTyped: 8, MemberRef: 9, Null: 10, End: 11, Library: 12,
    Null256: 13, NullMulti: 14, ArrPrim: 15, ArrObj: 16, ArrStr: 17 };
  const P = { Bool: 1, Byte: 2, Char: 3, Decimal: 5, Double: 6, Int16: 7, Int32: 8, Int64: 9,
    SByte: 10, Single: 11, TimeSpan: 12, DateTime: 13, UInt16: 14, UInt32: 15, UInt64: 16 };
  const PNAME = {}; Object.keys(P).forEach(k => PNAME[P[k]] = k);
  const B = { Primitive: 0, String: 1, Object: 2, SystemClass: 3, Class: 4, ObjectArray: 5, StringArray: 6, PrimitiveArray: 7 };

  const td = new TextDecoder('utf-8'), te = new TextEncoder();

  class Reader {
    constructor(u8) { this.u8 = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.p = 0; }
    byte() { return this.u8[this.p++]; }
    i32() { const v = this.dv.getInt32(this.p, true); this.p += 4; return v; }
    str() {
      let len = 0, shift = 0, b;
      do { b = this.byte(); len |= (b & 0x7f) << shift; shift += 7; } while (b & 0x80);
      const s = td.decode(this.u8.subarray(this.p, this.p + len)); this.p += len; return s;
    }
    prim(pt) {
      const dv = this.dv; let v;
      switch (pt) {
        case P.Bool: return this.byte() !== 0;
        case P.Byte: return this.byte();
        case P.SByte: v = dv.getInt8(this.p); this.p += 1; return v;
        case P.Char: {
          const b0 = this.u8[this.p]; const n = b0 < 0x80 ? 1 : b0 < 0xe0 ? 2 : b0 < 0xf0 ? 3 : 4;
          v = td.decode(this.u8.subarray(this.p, this.p + n)); this.p += n; return v;
        }
        case P.Decimal: return this.str();
        case P.Double: v = dv.getFloat64(this.p, true); this.p += 8; return v;
        case P.Single: v = dv.getFloat32(this.p, true); this.p += 4; return v;
        case P.Int16: v = dv.getInt16(this.p, true); this.p += 2; return v;
        case P.UInt16: v = dv.getUint16(this.p, true); this.p += 2; return v;
        case P.Int32: return this.i32();
        case P.UInt32: v = dv.getUint32(this.p, true); this.p += 4; return v;
        case P.Int64: case P.TimeSpan: case P.DateTime: v = dv.getBigInt64(this.p, true); this.p += 8; return v;
        case P.UInt64: v = dv.getBigUint64(this.p, true); this.p += 8; return v;
      }
      throw new Error('Unsupported primitive type ' + pt + ' at ' + this.p);
    }
  }

  class Writer {
    constructor() { this.buf = new Uint8Array(1 << 16); this.dv = new DataView(this.buf.buffer); this.p = 0; }
    need(n) {
      if (this.p + n <= this.buf.length) return;
      let sz = this.buf.length * 2; while (sz < this.p + n) sz *= 2;
      const nb = new Uint8Array(sz); nb.set(this.buf); this.buf = nb; this.dv = new DataView(nb.buffer);
    }
    byte(v) { this.need(1); this.buf[this.p++] = v; }
    i32(v) { this.need(4); this.dv.setInt32(this.p, v, true); this.p += 4; }
    str(s) {
      const b = te.encode(s); let len = b.length;
      this.need(5 + len);
      do { let x = len & 0x7f; len >>>= 7; if (len) x |= 0x80; this.buf[this.p++] = x; } while (len);
      this.buf.set(b, this.p); this.p += b.length;
    }
    prim(pt, v) {
      this.need(16);
      const dv = this.dv;
      switch (pt) {
        case P.Bool: this.buf[this.p++] = v ? 1 : 0; return;
        case P.Byte: this.buf[this.p++] = v; return;
        case P.SByte: dv.setInt8(this.p, v); this.p += 1; return;
        case P.Char: { const b = te.encode(v); this.need(b.length); this.buf.set(b, this.p); this.p += b.length; return; }
        case P.Decimal: this.str(v); return;
        case P.Double: dv.setFloat64(this.p, v, true); this.p += 8; return;
        case P.Single: dv.setFloat32(this.p, v, true); this.p += 4; return;
        case P.Int16: dv.setInt16(this.p, v, true); this.p += 2; return;
        case P.UInt16: dv.setUint16(this.p, v, true); this.p += 2; return;
        case P.Int32: dv.setInt32(this.p, v, true); this.p += 4; return;
        case P.UInt32: dv.setUint32(this.p, v, true); this.p += 4; return;
        case P.Int64: case P.TimeSpan: case P.DateTime: dv.setBigInt64(this.p, BigInt(v), true); this.p += 8; return;
        case P.UInt64: dv.setBigUint64(this.p, BigInt(v), true); this.p += 8; return;
      }
      throw new Error('Unsupported primitive type ' + pt);
    }
    result() { return this.buf.slice(0, this.p); }
  }

  /* ---------------- parse ---------------- */
  function parse(u8) {
    const r = new Reader(u8);
    const objects = new Map();   // objectId -> record
    const metas = new Map();     // objectId -> class meta (for ClassWithId)
    const records = [];

    function readTypeInfo(count) {
      const types = [], add = [];
      for (let i = 0; i < count; i++) types.push(r.byte());
      for (let i = 0; i < count; i++) add.push(readAdditional(types[i]));
      return { types, add };
    }
    function readAdditional(bt) {
      switch (bt) {
        case B.Primitive: case B.PrimitiveArray: return r.byte();
        case B.SystemClass: return r.str();
        case B.Class: return { name: r.str(), libraryId: r.i32() };
        default: return null;
      }
    }
    // read member values for a class according to its meta
    function readMembers(meta) {
      const vals = []; let i = 0; const n = meta.names.length;
      while (i < n) {
        if (meta.types[i] === B.Primitive) {
          vals.push({ prim: true, pt: meta.add[i], v: r.prim(meta.add[i]) }); i++;
        } else {
          const rec = readRecord(); vals.push(rec);
          if (rec.t === R.Null256 || rec.t === R.NullMulti) i += rec.count; else i++;
        }
      }
      return vals;
    }
    function readElems(total, binType, add) {
      const els = []; let i = 0;
      while (i < total) {
        if (binType === B.Primitive) { els.push({ prim: true, pt: add, v: r.prim(add) }); i++; }
        else {
          const rec = readRecord(); els.push(rec);
          if (rec.t === R.Null256 || rec.t === R.NullMulti) i += rec.count; else i++;
        }
      }
      return els;
    }

    function readRecord() {
      const start = r.p;
      const t = r.byte(); let rec;
      switch (t) {
        case R.Header: rec = { t, rootId: r.i32(), headerId: r.i32(), major: r.i32(), minor: r.i32() }; break;
        case R.Library: rec = { t, id: r.i32(), name: r.str() }; break;
        case R.ClassTyped: case R.SysClassTyped: {
          const id = r.i32(), name = r.str(), n = r.i32(), names = [];
          for (let i = 0; i < n; i++) names.push(r.str());
          const ti = readTypeInfo(n);
          const libraryId = t === R.ClassTyped ? r.i32() : undefined;
          const meta = { name, names, types: ti.types, add: ti.add, libraryId };
          metas.set(id, meta);
          rec = { t, id, meta }; rec.values = readMembers(meta); objects.set(id, rec); break;
        }
        case R.ClassWithId: {
          const id = r.i32(), metaId = r.i32(); const meta = metas.get(metaId);
          if (!meta) throw new Error('ClassWithId: unknown metadata id ' + metaId);
          metas.set(id, meta);
          rec = { t, id, metaId, meta }; rec.values = readMembers(meta); objects.set(id, rec); break;
        }
        case R.String: rec = { t, id: r.i32(), v: r.str() }; objects.set(rec.id, rec); break;
        case R.MemberRef: rec = { t, ref: r.i32() }; break;
        case R.Null: rec = { t }; break;
        case R.Null256: rec = { t, count: r.byte() }; break;
        case R.NullMulti: rec = { t, count: r.i32() }; break;
        case R.PrimTyped: { const pt = r.byte(); rec = { t, pt, v: r.prim(pt) }; break; }
        case R.ArrPrim: {
          const id = r.i32(), len = r.i32(), pt = r.byte(), vals = [];
          for (let i = 0; i < len; i++) vals.push(r.prim(pt));
          rec = { t, id, len, pt, vals }; objects.set(id, rec); break;
        }
        case R.ArrObj: case R.ArrStr: {
          const id = r.i32(), len = r.i32();
          rec = { t, id, len, elems: readElems(len, B.Object, null) }; objects.set(id, rec); break;
        }
        case R.BinaryArray: {
          const id = r.i32(), arrType = r.byte(), rank = r.i32(), lengths = [];
          for (let i = 0; i < rank; i++) lengths.push(r.i32());
          let lower = null;
          if (arrType === 3 || arrType === 4 || arrType === 5) { lower = []; for (let i = 0; i < rank; i++) lower.push(r.i32()); }
          const binType = r.byte(); const add = readAdditional(binType);
          const total = lengths.reduce((a, b) => a * b, 1);
          rec = { t, id, arrType, rank, lengths, lower, binType, add, elems: readElems(total, binType, add) };
          objects.set(id, rec); break;
        }
        case R.End: rec = { t }; break;
        default: throw new Error('Unsupported record type ' + t + ' at offset ' + start);
      }
      return rec;
    }

    while (true) {
      const rec = readRecord(); records.push(rec);
      if (rec.t === R.End) break;
      if (r.p >= u8.length) throw new Error('Unexpected end of stream (no MessageEnd)');
    }
    return { records, objects, trailing: u8.length - r.p };
  }

  /* ---------------- write ---------------- */
  function write(doc) {
    const w = new Writer();
    function writeAdditional(bt, a) {
      switch (bt) {
        case B.Primitive: case B.PrimitiveArray: w.byte(a); break;
        case B.SystemClass: w.str(a); break;
        case B.Class: w.str(a.name); w.i32(a.libraryId); break;
      }
    }
    function writeVal(v) { if (v.prim) w.prim(v.pt, v.v); else writeRecord(v); }
    function writeRecord(rec) {
      w.byte(rec.t);
      switch (rec.t) {
        case R.Header: w.i32(rec.rootId); w.i32(rec.headerId); w.i32(rec.major); w.i32(rec.minor); break;
        case R.Library: w.i32(rec.id); w.str(rec.name); break;
        case R.ClassTyped: case R.SysClassTyped: {
          const m = rec.meta; w.i32(rec.id); w.str(m.name); w.i32(m.names.length);
          m.names.forEach(n => w.str(n));
          m.types.forEach(t => w.byte(t));
          m.types.forEach((t, i) => writeAdditional(t, m.add[i]));
          if (rec.t === R.ClassTyped) w.i32(m.libraryId);
          rec.values.forEach(writeVal); break;
        }
        case R.ClassWithId: w.i32(rec.id); w.i32(rec.metaId); rec.values.forEach(writeVal); break;
        case R.String: w.i32(rec.id); w.str(rec.v); break;
        case R.MemberRef: w.i32(rec.ref); break;
        case R.Null: case R.End: break;
        case R.Null256: w.byte(rec.count); break;
        case R.NullMulti: w.i32(rec.count); break;
        case R.PrimTyped: w.byte(rec.pt); w.prim(rec.pt, rec.v); break;
        case R.ArrPrim: w.i32(rec.id); w.i32(rec.vals.length); w.byte(rec.pt); rec.vals.forEach(v => w.prim(rec.pt, v)); break;
        case R.ArrObj: case R.ArrStr: w.i32(rec.id); w.i32(rec.len); rec.elems.forEach(writeVal); break;
        case R.BinaryArray:
          w.i32(rec.id); w.byte(rec.arrType); w.i32(rec.rank); rec.lengths.forEach(l => w.i32(l));
          if (rec.lower) rec.lower.forEach(l => w.i32(l));
          w.byte(rec.binType); writeAdditional(rec.binType, rec.add); rec.elems.forEach(writeVal); break;
        default: throw new Error('Cannot write record type ' + rec.t);
      }
    }
    doc.records.forEach(writeRecord);
    return w.result();
  }

  return { parse, write, R, P, B, PNAME };
});
