// Reflection-based object browser/editor on top of the IL2CPP API. Pure C++ (no UIKit) so it can be unit-tested.
#pragma once
#include "il2cpp_api.hpp"
#include <string>
#include <vector>

namespace model {

enum Kind { KBool, KChar, KI1, KU1, KI2, KU2, KI4, KU4, KI8, KU8, KR4, KR8, KString, KStruct, KObject, KArray, KEnum, KOther };

// An object (or struct) whose fields can be listed.
struct Node {
  char* ptr = nullptr;              // object pointer, or pointer to struct data for value types
  Il2CppClass* klass = nullptr;
  bool isValue = false;
  bool isArray = false;
  Il2CppClass* elem = nullptr;      // arrays
  int elemSize = 0, length = 0;
};

struct Row {
  std::string step;                 // path step that leads to this row ("Field", "@StaticField", "[3]")
  std::string name, type, text;
  Kind kind = KOther, enumBase = KOther;
  bool editable = false, drill = false, isStatic = false;
  void* addr = nullptr;             // where the value lives (instance fields / elements)
  FieldInfo* field = nullptr;       // static fields
  Il2CppClass* klass = nullptr;     // declared class (structs / enums)
  uint64_t sbuf = 0;                // cached value of a static field
};

struct Root { const char* label; const char* ns; const char* cls; const char* field; };
const std::vector<Root>& roots();

Il2CppClass* findClass(const char* ns, const char* name);
bool resolveRoot(const Root& r, Node& out, std::string* err);
bool resolvePath(const Root& r, const std::vector<std::string>& path, Node& out, std::string* err);
std::vector<Row> rows(const Node& n, size_t maxRows = 400);
bool setValue(Row& r, const std::string& text, std::string* err);
bool drill(const Row& r, Node& out);

// Calls static method `cls.method(target, int)` (e.g. extension methods like SetCash) after checking its signature.
bool callSetInt(const char* ns, const char* cls, const char* method, void* target, const char* targetClsName, int value, std::string* err);

// Text dump of fields and method signatures for every class whose namespace starts with `nsPrefix`.
std::string dumpClasses(const char* nsPrefix);
}
