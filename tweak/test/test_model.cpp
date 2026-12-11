// Tests the reflection engine against a tiny fake IL2CPP runtime (objects with real memory layouts).
#include "../src/model.hpp"
#include <cassert>
#include <cstdio>
#include <cstring>
#include <map>
#include <string>
#include <vector>
using namespace il2;

struct Il2CppType { int code; Il2CppClass* cls; };
struct FieldInfo { const char* name; Il2CppType* type; size_t off; int flags; void* staticVal; };
struct MethodInfo { const char* name; std::vector<Il2CppType*> params; Il2CppType* ret; int flags; void (*fn)(void**); };
struct Il2CppClass { const char* ns; const char* name; Il2CppClass* parent; bool vt, en; int rank; Il2CppClass* elem; int elemSize;
                     std::vector<FieldInfo*> fields; std::vector<MethodInfo*> methods; Il2CppType type; Il2CppType* enumBase; };
struct Il2CppImage { std::vector<Il2CppClass*> classes; };
struct Il2CppAssembly { Il2CppImage img; };

static Il2CppAssembly asmb; static Il2CppAssembly* asmList[1] = { &asmb };
static Il2CppType tI4{T_I4, nullptr}, tR4{T_R4, nullptr}, tR8{T_R8, nullptr}, tBool{T_BOOLEAN, nullptr}, tStr{T_STRING, nullptr}, tU1{T_U1,nullptr};
static Il2CppClass* mk(const char* ns, const char* n, bool vt = false) {
  auto* c = new Il2CppClass{ns, n, nullptr, vt, false, 0, nullptr, 0, {}, {}, {}, nullptr};
  c->type = Il2CppType{vt ? T_VALUETYPE : T_CLASS, c}; asmb.img.classes.push_back(c); return c;
}
static FieldInfo* addF(Il2CppClass* c, const char* n, Il2CppType* t, size_t off, int fl = 0) {
  auto* f = new FieldInfo{n, t, off, fl, nullptr}; c->fields.push_back(f); return f;
}
static Il2CppType* tOf(Il2CppClass* c) { return &c->type; }

static void* newObj(Il2CppClass* c, size_t size) { char* p = (char*)calloc(1, size); *(Il2CppClass**)p = c; return p; }
static Il2CppClass* getClass(Il2CppObject* o) { return o->klass; }
static int cashSetTo = -1;
static void fakeSetCash(void** a) { cashSetTo = *(int*)a[1]; *(int*)((char*)a[0] + 0x10) = *(int*)a[1]; }

int main() {
  Il2CppClass* Large = mk("LargeNumbers", "LargeNumber", true);
  addF(Large, "coefficient", &tR8, 0x10); addF(Large, "magnitude", &tI4, 0x18);
  Il2CppClass* Mode = mk("Cards.Game.Enums", "GameMode", true); Mode->en = true; Mode->enumBase = &tU1;
  addF(Mode, "value__", &tU1, 0x10);
  Il2CppClass* Perk = mk("Cards.Game", "Perk"); addF(Perk, "id", &tI4, 0x10);
  Il2CppClass* PerkArr = mk("", "Perk[]"); PerkArr->rank = 1; PerkArr->elem = Perk; PerkArr->elemSize = 8;
  Il2CppClass* GS = mk("Cards.Game", "GameState");
  addF(GS, "Cash", &tI4, 0x10); addF(GS, "Mult", &tR4, 0x14); addF(GS, "Flag", &tBool, 0x18);
  addF(GS, "Name", &tStr, 0x20); addF(GS, "Score", tOf(Large), 0x28); addF(GS, "Perks", tOf(PerkArr), 0x38);
  Il2CppType tModeT{T_VALUETYPE, Mode}; addF(GS, "Mode", &tModeT, 0x40);
  FieldInfo* stat = addF(GS, "Counter", &tI4, 0, FIELD_STATIC); int ctr = 7; stat->staticVal = (void*)(intptr_t)ctr;
  Il2CppClass* AG = mk("Cards.Game", "ActiveGame");
  addF(AG, "gameState", tOf(GS), 0x10);
  FieldInfo* inst = addF(AG, "Instance", tOf(AG), 0, FIELD_STATIC);
  Il2CppClass* Ext = mk("Cards.Game", "GameStateExtensions");
  Ext->methods.push_back(new MethodInfo{"SetCash", {tOf(GS), &tI4}, nullptr, 0x10, fakeSetCash});

  // objects
  char* gs = (char*)newObj(GS, 0x50); char* ag = (char*)newObj(AG, 0x20); *(void**)(ag + 0x10) = gs; inst->staticVal = ag;
  *(int*)(gs + 0x10) = 123; *(float*)(gs + 0x14) = 1.5f; *(uint8_t*)(gs + 0x18) = 1;
  *(double*)(gs + 0x28 + 0 - 0x10 + 0x10) = 0; // placeholder (struct data pointer = gs+0x28; its fields live at +0x10-0x10)
  *(double*)(gs + 0x28) = 84.0098; *(int*)(gs + 0x28 + 8) = 2;   // coefficient at struct+0, magnitude at struct+8
  *(uint8_t*)(gs + 0x40) = 3;
  char* arr = (char*)newObj(PerkArr, kArrayData + 16);
  *(uint32_t*)(arr + 0x18) = 2;
  char* p0 = (char*)newObj(Perk, 0x18); *(int*)(p0 + 0x10) = 40; char* p1 = (char*)newObj(Perk, 0x18); *(int*)(p1 + 0x10) = 59;
  *(void**)(arr + kArrayData) = p0; *(void**)(arr + kArrayData + 8) = p1; *(void**)(gs + 0x38) = arr;

  // wire the fake API
  A.domain_get = []() -> Il2CppDomain* { return (Il2CppDomain*)1; };
  A.domain_get_assemblies = [](const Il2CppDomain*, size_t* n) { *n = 1; return asmList; };
  A.assembly_get_image = [](const Il2CppAssembly* a) { return &a->img; };
  A.image_get_class_count = [](const Il2CppImage* i) { return i->classes.size(); };
  A.image_get_class = [](const Il2CppImage* i, size_t k) -> const Il2CppClass* { return i->classes[k]; };
  A.class_from_name = [](const Il2CppImage* i, const char* ns, const char* n) -> Il2CppClass* { for (auto* c : i->classes) if (!strcmp(c->ns, ns) && !strcmp(c->name, n)) return c; return nullptr; };
  A.class_get_fields = [](Il2CppClass* c, void** it) -> FieldInfo* { size_t i = (size_t)*it; if (i >= c->fields.size()) return nullptr; *it = (void*)(i + 1); return c->fields[i]; };
  A.class_get_methods = [](Il2CppClass* c, void** it) -> const MethodInfo* { size_t i = (size_t)*it; if (i >= c->methods.size()) return nullptr; *it = (void*)(i + 1); return c->methods[i]; };
  A.class_get_method_from_name = [](Il2CppClass* c, const char* n, int pc) -> const MethodInfo* { for (auto* m : c->methods) if (!strcmp(m->name, n) && (int)m->params.size() == pc) return m; return nullptr; };
  A.class_get_parent = [](Il2CppClass* c) { return c->parent; };
  A.class_get_element_class = [](Il2CppClass* c) { return c->elem; };
  A.class_get_name = [](Il2CppClass* c) { return c->name; };
  A.class_get_namespace = [](Il2CppClass* c) { return c->ns; };
  A.class_is_valuetype = [](const Il2CppClass* c) { return c->vt; };
  A.class_is_enum = [](const Il2CppClass* c) { return c->en; };
  A.class_enum_basetype = [](Il2CppClass* c) -> const Il2CppType* { return c->enumBase; };
  A.class_get_type = [](Il2CppClass* c) -> const Il2CppType* { return &c->type; };
  A.class_from_type = [](const Il2CppType* t) { return t->cls; };
  A.class_get_rank = [](const Il2CppClass* c) { return c->rank; };
  A.class_array_element_size = [](const Il2CppClass* c) { return c->elemSize; };
  A.field_get_name = [](FieldInfo* f) { return f->name; };
  A.field_get_type = [](FieldInfo* f) -> const Il2CppType* { return f->type; };
  A.field_get_offset = [](FieldInfo* f) { return f->off; };
  A.field_get_flags = [](FieldInfo* f) { return f->flags; };
  A.field_static_get_value = [](FieldInfo* f, void* out) { *(void**)out = f->staticVal; };
  A.field_static_set_value = [](FieldInfo* f, void* in) { f->staticVal = *(void**)in; };
  A.type_get_type = [](const Il2CppType* t) { return t->code; };
  A.type_get_name = [](const Il2CppType* t) { return strdup(t->cls ? t->cls->name : "prim"); };
  A.object_get_class = getClass;
  A.string_new = [](const char* s) -> Il2CppObject* {
    int n = (int)strlen(s); char* p = (char*)calloc(1, kStringChars + 2 * n + 2);
    *(int*)(p + kStringLen) = n; for (int i = 0; i < n; i++) ((uint16_t*)(p + kStringChars))[i] = (uint8_t)s[i]; return (Il2CppObject*)p; };
  A.runtime_invoke = [](const MethodInfo* m, void*, void** args, Il2CppObject**) -> Il2CppObject* { m->fn(args); return nullptr; };
  A.method_get_name = [](const MethodInfo* m) { return m->name; };
  A.method_get_param_count = [](const MethodInfo* m) { return (uint32_t)m->params.size(); };
  A.method_get_param = [](const MethodInfo* m, uint32_t i) -> const Il2CppType* { return m->params[i]; };
  A.method_get_return_type = [](const MethodInfo*) -> const Il2CppType* { return &tI4; };
  A.method_get_flags = [](const MethodInfo* m, uint32_t*) { return (uint32_t)m->flags; };
  A.array_length = [](Il2CppObject* o) { return *(uint32_t*)((char*)o + 0x18); };
  A.runtime_class_init = [](Il2CppClass*) {};
  A.free_ = [](void* p) { free(p); };

  auto find = [](std::vector<model::Row>& v, const char* step) -> model::Row& { for (auto& r : v) if (r.step == step) return r; fprintf(stderr, "row %s missing\n", step); abort(); };
  std::string err; model::Node n;
  model::Root root{"x", "Cards.Game", "ActiveGame", "Instance"};
  assert(model::resolvePath(root, {"gameState"}, n, &err));
  auto r = model::rows(n);
  assert(find(r, "Cash").text == "123"); assert(find(r, "Mult").text == "1.5"); assert(find(r, "Flag").text == "true");
  assert(find(r, "Mode").text == "3"); assert(find(r, "@Counter").text == "7");
  assert(find(r, "Score").drill && find(r, "Perks").drill);

  // edits
  assert(model::setValue(find(r, "Cash"), "99999", &err)); assert(*(int*)(gs + 0x10) == 99999);
  assert(!model::setValue(find(r, "Cash"), "abc", &err)); assert(*(int*)(gs + 0x10) == 99999);
  assert(!model::setValue(find(r, "Cash"), "99999999999", &err));
  assert(model::setValue(find(r, "Mult"), "2.25", &err)); assert(*(float*)(gs + 0x14) == 2.25f);
  assert(model::setValue(find(r, "Flag"), "false", &err)); assert(*(uint8_t*)(gs + 0x18) == 0);
  assert(model::setValue(find(r, "Mode"), "9", &err)); assert(*(uint8_t*)(gs + 0x40) == 9 && *(uint8_t*)(gs + 0x41) == 0);
  assert(!model::setValue(find(r, "Mode"), "300", &err));
  assert(model::setValue(find(r, "Name"), "Gwen", &err));
  r = model::rows(n); assert(find(r, "Name").text == "\"Gwen\"");
  assert(model::setValue(find(r, "@Counter"), "42", &err)); assert((int)(intptr_t)stat->staticVal == 42);

  // struct drill (inline struct: offsets include the 16-byte object header)
  model::Node sn; assert(model::resolvePath(root, {"gameState", "Score"}, sn, &err));
  auto sr = model::rows(sn);
  assert(sr.size() == 2); assert(strtod(find(sr, "coefficient").text.c_str(), nullptr) == 84.0098); assert(find(sr, "magnitude").text == "2");
  assert(model::setValue(find(sr, "magnitude"), "5", &err)); assert(*(int*)(gs + 0x28 + 8) == 5);

  // array drill and element drill
  model::Node an; assert(model::resolvePath(root, {"gameState", "Perks"}, an, &err));
  auto ar = model::rows(an); assert(ar.size() == 2 && ar[0].step == "[0]" && ar[0].drill);
  model::Node pn; assert(model::resolvePath(root, {"gameState", "Perks", "[1]"}, pn, &err));
  auto pr = model::rows(pn); assert(find(pr, "id").text == "59");
  assert(model::setValue(find(pr, "id"), "74", &err)); assert(*(int*)(p1 + 0x10) == 74);

  // stale path is reported, not crashed on
  assert(!model::resolvePath(root, {"gameState", "Nope"}, n, &err)); assert(err.find("gone") == 0);

  // method call with signature check
  assert(model::callSetInt("Cards.Game", "GameStateExtensions", "SetCash", gs, "GameState", 555, &err)); assert(cashSetTo == 555);
  assert(!model::callSetInt("Cards.Game", "GameStateExtensions", "SetCash", gs, "WrongClass", 1, &err));
  assert(!model::callSetInt("Cards.Game", "GameStateExtensions", "Missing", gs, "GameState", 1, &err));

  std::string d = model::dumpClasses("Cards.Game");
  assert(d.find("## Cards.Game.GameState") != std::string::npos && d.find("M static") != std::string::npos);
  printf("all engine tests passed\n");
  return 0;
}
