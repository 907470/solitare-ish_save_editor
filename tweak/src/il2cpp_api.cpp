#include "il2cpp_api.hpp"
#include <dlfcn.h>

namespace il2 {
Api A = {};
bool load(void* h, const char** missing) {
  struct E { const char* sym; void** slot; };
  const E tbl[] = {
    {"il2cpp_domain_get", (void**)&A.domain_get}, {"il2cpp_domain_get_assemblies", (void**)&A.domain_get_assemblies},
    {"il2cpp_assembly_get_image", (void**)&A.assembly_get_image}, {"il2cpp_image_get_class_count", (void**)&A.image_get_class_count},
    {"il2cpp_image_get_class", (void**)&A.image_get_class}, {"il2cpp_class_from_name", (void**)&A.class_from_name},
    {"il2cpp_class_get_fields", (void**)&A.class_get_fields}, {"il2cpp_class_get_methods", (void**)&A.class_get_methods},
    {"il2cpp_class_get_method_from_name", (void**)&A.class_get_method_from_name}, {"il2cpp_class_get_parent", (void**)&A.class_get_parent},
    {"il2cpp_class_get_element_class", (void**)&A.class_get_element_class}, {"il2cpp_class_get_name", (void**)&A.class_get_name},
    {"il2cpp_class_get_namespace", (void**)&A.class_get_namespace}, {"il2cpp_class_is_valuetype", (void**)&A.class_is_valuetype},
    {"il2cpp_class_is_enum", (void**)&A.class_is_enum}, {"il2cpp_class_enum_basetype", (void**)&A.class_enum_basetype},
    {"il2cpp_class_get_type", (void**)&A.class_get_type}, {"il2cpp_class_from_type", (void**)&A.class_from_type},
    {"il2cpp_class_get_rank", (void**)&A.class_get_rank}, {"il2cpp_class_array_element_size", (void**)&A.class_array_element_size},
    {"il2cpp_field_get_name", (void**)&A.field_get_name}, {"il2cpp_field_get_type", (void**)&A.field_get_type},
    {"il2cpp_field_get_offset", (void**)&A.field_get_offset}, {"il2cpp_field_get_flags", (void**)&A.field_get_flags},
    {"il2cpp_field_static_get_value", (void**)&A.field_static_get_value}, {"il2cpp_field_static_set_value", (void**)&A.field_static_set_value},
    {"il2cpp_type_get_type", (void**)&A.type_get_type}, {"il2cpp_type_get_name", (void**)&A.type_get_name},
    {"il2cpp_object_get_class", (void**)&A.object_get_class}, {"il2cpp_string_new", (void**)&A.string_new},
    {"il2cpp_runtime_invoke", (void**)&A.runtime_invoke}, {"il2cpp_method_get_name", (void**)&A.method_get_name},
    {"il2cpp_method_get_param_count", (void**)&A.method_get_param_count}, {"il2cpp_method_get_param", (void**)&A.method_get_param},
    {"il2cpp_method_get_return_type", (void**)&A.method_get_return_type}, {"il2cpp_method_get_flags", (void**)&A.method_get_flags},
    {"il2cpp_thread_attach", (void**)&A.thread_attach}, {"il2cpp_array_length", (void**)&A.array_length},
    {"il2cpp_runtime_class_init", (void**)&A.runtime_class_init}, {"il2cpp_free", (void**)&A.free_},
  };
  for (const E& e : tbl) {
    *e.slot = dlsym(h, e.sym);
    if (!*e.slot) { if (missing) *missing = e.sym; return false; }
  }
  return true;
}
}
