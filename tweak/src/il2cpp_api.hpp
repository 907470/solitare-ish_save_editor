// Minimal dynamic binding to the IL2CPP C API exported by UnityFramework.
// Everything is looked up by name at runtime, so no game offsets are needed.
#pragma once
#include <cstddef>
#include <cstdint>

struct Il2CppDomain; struct Il2CppAssembly; struct Il2CppImage; struct Il2CppClass;
struct FieldInfo; struct MethodInfo; struct Il2CppType; struct Il2CppThread;
struct Il2CppObject { Il2CppClass* klass; void* monitor; };

namespace il2 {

// type codes returned by type_get_type()
enum { T_BOOLEAN = 2, T_CHAR = 3, T_I1 = 4, T_U1 = 5, T_I2 = 6, T_U2 = 7, T_I4 = 8, T_U4 = 9, T_I8 = 10, T_U8 = 11,
       T_R4 = 12, T_R8 = 13, T_STRING = 14, T_VALUETYPE = 17, T_CLASS = 18, T_ARRAY = 20, T_GENERICINST = 21,
       T_OBJECT = 28, T_SZARRAY = 29 };
enum { FIELD_STATIC = 0x10, FIELD_LITERAL = 0x40 };
constexpr int kObjectHeader = 16;   // sizeof(Il2CppObject) on 64-bit
constexpr int kArrayData = 32;      // offset of element 0 in an Il2CppArray (64-bit)
constexpr int kStringChars = 20;    // offset of UTF-16 data in an Il2CppString (64-bit)
constexpr int kStringLen = 16;

struct Api {
  Il2CppDomain* (*domain_get)();
  Il2CppAssembly** (*domain_get_assemblies)(const Il2CppDomain*, size_t*);
  const Il2CppImage* (*assembly_get_image)(const Il2CppAssembly*);
  size_t (*image_get_class_count)(const Il2CppImage*);
  const Il2CppClass* (*image_get_class)(const Il2CppImage*, size_t);
  Il2CppClass* (*class_from_name)(const Il2CppImage*, const char*, const char*);
  FieldInfo* (*class_get_fields)(Il2CppClass*, void**);
  const MethodInfo* (*class_get_methods)(Il2CppClass*, void**);
  const MethodInfo* (*class_get_method_from_name)(Il2CppClass*, const char*, int);
  Il2CppClass* (*class_get_parent)(Il2CppClass*);
  Il2CppClass* (*class_get_element_class)(Il2CppClass*);
  const char* (*class_get_name)(Il2CppClass*);
  const char* (*class_get_namespace)(Il2CppClass*);
  bool (*class_is_valuetype)(const Il2CppClass*);
  bool (*class_is_enum)(const Il2CppClass*);
  const Il2CppType* (*class_enum_basetype)(Il2CppClass*);
  const Il2CppType* (*class_get_type)(Il2CppClass*);
  Il2CppClass* (*class_from_type)(const Il2CppType*);
  int (*class_get_rank)(const Il2CppClass*);
  int (*class_array_element_size)(const Il2CppClass*);
  const char* (*field_get_name)(FieldInfo*);
  const Il2CppType* (*field_get_type)(FieldInfo*);
  size_t (*field_get_offset)(FieldInfo*);
  int (*field_get_flags)(FieldInfo*);
  void (*field_static_get_value)(FieldInfo*, void*);
  void (*field_static_set_value)(FieldInfo*, void*);
  int (*type_get_type)(const Il2CppType*);
  char* (*type_get_name)(const Il2CppType*);
  Il2CppClass* (*object_get_class)(Il2CppObject*);
  Il2CppObject* (*string_new)(const char*);
  Il2CppObject* (*runtime_invoke)(const MethodInfo*, void*, void**, Il2CppObject**);
  const char* (*method_get_name)(const MethodInfo*);
  uint32_t (*method_get_param_count)(const MethodInfo*);
  const Il2CppType* (*method_get_param)(const MethodInfo*, uint32_t);
  const Il2CppType* (*method_get_return_type)(const MethodInfo*);
  uint32_t (*method_get_flags)(const MethodInfo*, uint32_t*);
  Il2CppThread* (*thread_attach)(Il2CppDomain*);
  uint32_t (*array_length)(Il2CppObject*);
  void (*runtime_class_init)(Il2CppClass*);
  void (*free_)(void*);
};

extern Api A;
// Fill A by dlsym on `handle` (UnityFramework). Returns false and names the first missing symbol in *missing.
bool load(void* handle, const char** missing);
}
