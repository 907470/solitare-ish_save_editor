#include "model.hpp"
#include <cstdio>
#include <cstdlib>
#include <cstring>

using namespace il2;

namespace model {

static std::string tname(const Il2CppType* t) {
  if (!t) return "?";
  char* s = A.type_get_name(t);
  std::string r = s ? s : "?";
  if (s && A.free_) A.free_(s);
  return r;
}

static Kind kindOfType(const Il2CppType* t, Il2CppClass** kls = nullptr, Kind* enumBase = nullptr) {
  int c = A.type_get_type(t);
  switch (c) {
    case T_BOOLEAN: return KBool; case T_CHAR: return KChar; case T_I1: return KI1; case T_U1: return KU1;
    case T_I2: return KI2; case T_U2: return KU2; case T_I4: return KI4; case T_U4: return KU4;
    case T_I8: return KI8; case T_U8: return KU8; case T_R4: return KR4; case T_R8: return KR8;
    case T_STRING: return KString;
    case T_SZARRAY: case T_ARRAY: return KArray;
    case T_VALUETYPE: case T_GENERICINST: {
      Il2CppClass* k = A.class_from_type(t);
      if (kls) *kls = k;
      if (!k) return KOther;
      if (A.class_is_enum(k)) {
        if (enumBase) { Kind b = kindOfType(A.class_enum_basetype(k)); *enumBase = b; }
        return KEnum;
      }
      return A.class_is_valuetype(k) ? KStruct : KObject;
    }
    case T_CLASS: case T_OBJECT: if (kls) *kls = A.class_from_type(t); return KObject;
  }
  return KOther;
}

static int sizeOfKind(Kind k) {
  switch (k) {
    case KBool: case KI1: case KU1: return 1;
    case KChar: case KI2: case KU2: return 2;
    case KI4: case KU4: case KR4: return 4;
    case KI8: case KU8: case KR8: return 8;
    default: return 8;
  }
}

static std::string utf16to8(const uint16_t* p, int n) {
  std::string o;
  for (int i = 0; i < n; i++) {
    uint32_t c = p[i];
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < n && p[i + 1] >= 0xDC00 && p[i + 1] < 0xE000) { c = 0x10000 + ((c - 0xD800) << 10) + (p[i + 1] - 0xDC00); i++; }
    if (c < 0x80) o += (char)c;
    else if (c < 0x800) { o += (char)(0xC0 | (c >> 6)); o += (char)(0x80 | (c & 63)); }
    else if (c < 0x10000) { o += (char)(0xE0 | (c >> 12)); o += (char)(0x80 | ((c >> 6) & 63)); o += (char)(0x80 | (c & 63)); }
    else { o += (char)(0xF0 | (c >> 18)); o += (char)(0x80 | ((c >> 12) & 63)); o += (char)(0x80 | ((c >> 6) & 63)); o += (char)(0x80 | (c & 63)); }
  }
  return o;
}

static std::string readPrim(Kind k, const void* a, Kind enumBase = KOther) {
  char b[64];
  if (k == KEnum) k = enumBase == KOther ? KI4 : enumBase;
  switch (k) {
    case KBool: return *(const uint8_t*)a ? "true" : "false";
    case KChar: snprintf(b, sizeof b, "%u", *(const uint16_t*)a); return b;
    case KI1: snprintf(b, sizeof b, "%d", *(const int8_t*)a); return b;
    case KU1: snprintf(b, sizeof b, "%u", *(const uint8_t*)a); return b;
    case KI2: snprintf(b, sizeof b, "%d", *(const int16_t*)a); return b;
    case KU2: snprintf(b, sizeof b, "%u", *(const uint16_t*)a); return b;
    case KI4: snprintf(b, sizeof b, "%d", *(const int32_t*)a); return b;
    case KU4: snprintf(b, sizeof b, "%u", *(const uint32_t*)a); return b;
    case KI8: snprintf(b, sizeof b, "%lld", (long long)*(const int64_t*)a); return b;
    case KU8: snprintf(b, sizeof b, "%llu", (unsigned long long)*(const uint64_t*)a); return b;
    case KR4: snprintf(b, sizeof b, "%.9g", *(const float*)a); return b;
    case KR8: snprintf(b, sizeof b, "%.17g", *(const double*)a); return b;
    default: return "?";
  }
}

static bool isPrim(Kind k) { return k <= KR8 || k == KEnum; }

static std::string describeRef(void* obj) {
  if (!obj) return "null";
  Il2CppClass* k = A.object_get_class((Il2CppObject*)obj);
  return k ? A.class_get_name(k) : "?";
}

static std::string readString(void* s) {
  if (!s) return "null";
  int n = *(int32_t*)((char*)s + kStringLen);
  if (n < 0 || n > 4096) return "(string?)";
  return "\"" + utf16to8((const uint16_t*)((char*)s + kStringChars), n) + "\"";
}

Il2CppClass* findClass(const char* ns, const char* name) {
  size_t n = 0;
  Il2CppAssembly** as = A.domain_get_assemblies(A.domain_get(), &n);
  for (size_t i = 0; i < n; i++) {
    const Il2CppImage* img = A.assembly_get_image(as[i]);
    if (!img) continue;
    Il2CppClass* k = A.class_from_name(img, ns, name);
    if (k) return k;
  }
  return nullptr;
}

const std::vector<Root>& roots() {
  static const std::vector<Root> r = {
    {"Run state (live)", "Cards.Game", "ActiveGame", "Instance"},
    {"Save data (live)", "Cards.Save", "SaveSystem", "instance"},
    {"Game manager", "Cards.Managers", "GameManager", "Instance"},
  };
  return r;
}

static FieldInfo* fieldByName(Il2CppClass* k, const char* name, bool wantStatic) {
  for (Il2CppClass* c = k; c; c = A.class_get_parent(c)) {
    void* it = nullptr;
    while (FieldInfo* f = A.class_get_fields(c, &it)) {
      bool st = (A.field_get_flags(f) & FIELD_STATIC) != 0;
      if (st == wantStatic && strcmp(A.field_get_name(f), name) == 0) return f;
    }
  }
  return nullptr;
}

static Node nodeFromObject(void* obj) {
  Node n; n.ptr = (char*)obj;
  n.klass = A.object_get_class((Il2CppObject*)obj);
  if (n.klass && A.class_get_rank(n.klass) > 0) {
    n.isArray = true;
    n.elem = A.class_get_element_class(n.klass);
    n.elemSize = A.class_array_element_size(n.klass);
    n.length = (int)A.array_length((Il2CppObject*)obj);
  }
  return n;
}

bool resolveRoot(const Root& r, Node& out, std::string* err) {
  Il2CppClass* k = findClass(r.ns, r.cls);
  if (!k) { if (err) *err = std::string("class not found: ") + r.cls; return false; }
  A.runtime_class_init(k);
  FieldInfo* f = fieldByName(k, r.field, true);
  if (!f) { if (err) *err = std::string("static field not found: ") + r.field; return false; }
  void* obj = nullptr;
  A.field_static_get_value(f, &obj);
  if (!obj) { if (err) *err = std::string(r.cls) + "." + r.field + " is null (not in a game yet?)"; return false; }
  out = nodeFromObject(obj);
  return true;
}

static Row makeFieldRow(FieldInfo* f, const Node& n) {
  Row r; r.field = f;
  r.name = A.field_get_name(f);
  const Il2CppType* t = A.field_get_type(f);
  r.type = tname(t);
  r.isStatic = (A.field_get_flags(f) & FIELD_STATIC) != 0;
  r.step = (r.isStatic ? "@" : "") + r.name;
  r.kind = kindOfType(t, &r.klass, &r.enumBase);
  void* where = nullptr;
  if (r.isStatic) {
    if (isPrim(r.kind) || r.kind == KString || r.kind == KObject || r.kind == KArray) {
      A.field_static_get_value(f, &r.sbuf); where = &r.sbuf;   // sbuf (8 bytes) is large enough for these kinds
    }
  } else {
    where = n.ptr + A.field_get_offset(f) - (n.isValue ? kObjectHeader : 0);
    r.addr = where;
  }
  if (!where) { r.text = "(static struct)"; return r; }
  if (isPrim(r.kind)) { r.text = readPrim(r.kind, where, r.enumBase); r.editable = true; }
  else if (r.kind == KString) { r.text = readString(*(void**)where); r.editable = true; }
  else if (r.kind == KObject || r.kind == KArray) {
    void* o = *(void**)where; r.text = describeRef(o); r.drill = o != nullptr;
  } else if (r.kind == KStruct) { r.text = std::string("{") + (r.klass ? A.class_get_name(r.klass) : "struct") + "}"; r.drill = !r.isStatic; }
  else r.text = "(unsupported)";
  return r;
}

std::vector<Row> rows(const Node& n, size_t maxRows) {
  std::vector<Row> out;
  if (!n.ptr || !n.klass) return out;
  if (n.isArray) {
    Kind ek = KOther, eb = KOther; Il2CppClass* ekls = nullptr;
    ekls = n.elem; ek = kindOfType(A.class_get_type(n.elem), &ekls, &eb);
    char* data = n.ptr + kArrayData;
    for (int i = 0; i < n.length && out.size() < maxRows; i++) {
      Row r; r.step = "[" + std::to_string(i) + "]"; r.name = r.step;
      r.type = A.class_get_name(n.elem); r.kind = ek; r.enumBase = eb; r.klass = ekls;
      void* a = data + (size_t)i * n.elemSize; r.addr = a;
      if (isPrim(ek)) { r.text = readPrim(ek, a, eb); r.editable = true; }
      else if (ek == KString) { r.text = readString(*(void**)a); r.editable = true; }
      else if (ek == KStruct) { r.text = std::string("{") + A.class_get_name(n.elem) + "}"; r.drill = true; }
      else { void* o = *(void**)a; r.text = describeRef(o); r.drill = o != nullptr; }
      out.push_back(r);
    }
    return out;
  }
  // instance fields (most-derived class first), then statics
  for (int pass = 0; pass < 2; pass++) {
    for (Il2CppClass* c = n.klass; c; c = A.class_get_parent(c)) {
      void* it = nullptr;
      while (FieldInfo* f = A.class_get_fields(c, &it)) {
        int fl = A.field_get_flags(f);
        bool st = (fl & FIELD_STATIC) != 0;
        if (st != (pass == 1) || (fl & FIELD_LITERAL)) continue;
        if (out.size() >= maxRows) return out;
        out.push_back(makeFieldRow(f, n));
      }
    }
  }
  return out;
}

static bool parseInto(Kind k, Kind eb, const std::string& s, void* dst, std::string* err) {
  if (k == KEnum) k = eb == KOther ? KI4 : eb;
  char* end = nullptr;
  auto bad = [&](const char* m) { if (err) *err = m; return false; };
  switch (k) {
    case KBool: {
      if (s == "1" || s == "true" || s == "True" || s == "yes") *(uint8_t*)dst = 1;
      else if (s == "0" || s == "false" || s == "False" || s == "no") *(uint8_t*)dst = 0;
      else return bad("enter true/false");
      return true;
    }
    case KR4: { float v = strtof(s.c_str(), &end); if (end == s.c_str() || *end) return bad("not a number"); *(float*)dst = v; return true; }
    case KR8: { double v = strtod(s.c_str(), &end); if (end == s.c_str() || *end) return bad("not a number"); *(double*)dst = v; return true; }
    case KU1: case KU2: case KU4: case KU8: case KChar: {
      if (!s.empty() && s[0] == '-') return bad("must be >= 0");
      unsigned long long v = strtoull(s.c_str(), &end, 0); if (end == s.c_str() || *end) return bad("not an integer");
      unsigned long long mx = k == KU1 ? 0xFFull : (k == KU2 || k == KChar) ? 0xFFFFull : k == KU4 ? 0xFFFFFFFFull : ~0ull;
      if (v > mx) return bad("out of range");
      if (k == KU1) *(uint8_t*)dst = (uint8_t)v; else if (k == KU2 || k == KChar) *(uint16_t*)dst = (uint16_t)v;
      else if (k == KU4) *(uint32_t*)dst = (uint32_t)v; else *(uint64_t*)dst = v;
      return true;
    }
    case KI1: case KI2: case KI4: case KI8: {
      long long v = strtoll(s.c_str(), &end, 0); if (end == s.c_str() || *end) return bad("not an integer");
      long long mn = k == KI1 ? -128 : k == KI2 ? -32768 : k == KI4 ? -2147483648ll : (-9223372036854775807ll - 1);
      long long mx = k == KI1 ? 127 : k == KI2 ? 32767 : k == KI4 ? 2147483647ll : 9223372036854775807ll;
      if (v < mn || v > mx) return bad("out of range");
      if (k == KI1) *(int8_t*)dst = (int8_t)v; else if (k == KI2) *(int16_t*)dst = (int16_t)v;
      else if (k == KI4) *(int32_t*)dst = (int32_t)v; else *(int64_t*)dst = v;
      return true;
    }
    default: return bad("can't edit this type");
  }
}

bool setValue(Row& r, const std::string& text, std::string* err) {
  if (!r.editable) { if (err) *err = "read-only"; return false; }
  if (r.kind == KString) {
    Il2CppObject* s = A.string_new(text.c_str());
    if (!s) { if (err) *err = "string alloc failed"; return false; }
    if (r.isStatic) { void* p = s; A.field_static_set_value(r.field, &p); r.sbuf = (uint64_t)(uintptr_t)s; }
    else *(void**)r.addr = s;
    return true;
  }
  if (r.isStatic) {
    uint64_t buf = 0;
    if (!parseInto(r.kind, r.enumBase, text, &buf, err)) return false;
    A.field_static_set_value(r.field, &buf); r.sbuf = buf; return true;
  }
  // parse into a scratch buffer first so a bad value never half-writes
  uint64_t buf = 0;
  if (!parseInto(r.kind, r.enumBase, text, &buf, err)) return false;
  Kind k = r.kind == KEnum ? (r.enumBase == KOther ? KI4 : r.enumBase) : r.kind;
  memcpy(r.addr, &buf, sizeOfKind(k));
  return true;
}

bool drill(const Row& r, Node& out) {
  const void* where = r.isStatic ? (const void*)&r.sbuf : r.addr;
  if (!where) return false;
  if (r.kind == KStruct) {
    if (r.isStatic || !r.klass) return false;
    out = Node(); out.ptr = (char*)r.addr; out.klass = r.klass; out.isValue = true; return true;
  }
  if (r.kind == KObject || r.kind == KArray) {
    void* o = *(void* const*)where; if (!o) return false;
    out = nodeFromObject(o); return out.klass != nullptr;
  }
  return false;
}

bool resolvePath(const Root& root, const std::vector<std::string>& path, Node& out, std::string* err) {
  Node cur;
  if (!resolveRoot(root, cur, err)) return false;
  for (const std::string& step : path) {
    bool found = false;
    for (Row& r : rows(cur, 100000)) {
      if (r.step != step) continue;
      if (!drill(r, cur)) { if (err) *err = "can't open " + step; return false; }
      found = true; break;
    }
    if (!found) { if (err) *err = "gone: " + step; return false; }
  }
  out = cur; return true;
}

bool callSetInt(const char* ns, const char* cls, const char* method, void* target, const char* targetClsName, int value, std::string* err) {
  Il2CppClass* k = findClass(ns, cls);
  if (!k) { if (err) *err = std::string("no class ") + cls; return false; }
  const MethodInfo* m = A.class_get_method_from_name(k, method, 2);
  if (!m) { if (err) *err = std::string("no method ") + method; return false; }
  if (A.method_get_param_count(m) != 2) { if (err) *err = "unexpected parameter count"; return false; }
  const Il2CppType* p0 = A.method_get_param(m, 0); const Il2CppType* p1 = A.method_get_param(m, 1);
  Il2CppClass* c0 = A.class_from_type(p0);
  if (!c0 || strcmp(A.class_get_name(c0), targetClsName) != 0 || A.type_get_type(p1) != T_I4) {
    if (err) *err = std::string("signature mismatch: ") + tname(p0) + ", " + tname(p1);
    return false;
  }
  void* args[2] = { target, &value };
  Il2CppObject* exc = nullptr;
  A.runtime_invoke(m, nullptr, args, &exc);
  if (exc) { if (err) *err = "game threw an exception"; return false; }
  return true;
}

std::string dumpClasses(const char* nsPrefix) {
  std::string out;
  size_t n = 0;
  Il2CppAssembly** as = A.domain_get_assemblies(A.domain_get(), &n);
  size_t plen = strlen(nsPrefix);
  for (size_t i = 0; i < n; i++) {
    const Il2CppImage* img = A.assembly_get_image(as[i]);
    size_t cc = A.image_get_class_count(img);
    for (size_t j = 0; j < cc; j++) {
      Il2CppClass* k = (Il2CppClass*)A.image_get_class(img, j);
      const char* ns = A.class_get_namespace(k);
      if (strncmp(ns, nsPrefix, plen) != 0) continue;
      out += std::string("\n## ") + ns + "." + A.class_get_name(k) + "\n";
      void* it = nullptr;
      while (FieldInfo* f = A.class_get_fields(k, &it)) {
        int fl = A.field_get_flags(f);
        char b[64]; snprintf(b, sizeof b, "  +0x%zx ", (size_t)A.field_get_offset(f));
        out += std::string("  F ") + ((fl & FIELD_STATIC) ? "static " : "") + tname(A.field_get_type(f)) + " " + A.field_get_name(f) +
               ((fl & FIELD_STATIC) ? "" : b) + "\n";
      }
      it = nullptr;
      while (const MethodInfo* m = A.class_get_methods(k, &it)) {
        uint32_t ifl = 0; uint32_t fl = A.method_get_flags(m, &ifl);
        out += std::string("  M ") + ((fl & 0x10) ? "static " : "") + tname(A.method_get_return_type(m)) + " " + A.method_get_name(m) + "(";
        uint32_t pc = A.method_get_param_count(m);
        for (uint32_t p = 0; p < pc; p++) out += (p ? ", " : "") + tname(A.method_get_param(m, p));
        out += ")\n";
      }
    }
  }
  return out;
}

}  // namespace model
