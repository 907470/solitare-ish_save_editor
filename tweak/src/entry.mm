// Dylib entry point: waits for UnityFramework + IL2CPP to come up, then installs the overlay.
#import <UIKit/UIKit.h>
#import <dlfcn.h>
#include "il2cpp_api.hpp"
#include "model.hpp"

extern "C" void SXInstallOverlay(const char* status, bool failed);

static bool gApiLoaded = false;

static void tick(int n) {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(1.0 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
    NSString* p = [[NSBundle mainBundle].bundlePath stringByAppendingPathComponent:@"Frameworks/UnityFramework.framework/UnityFramework"];
    void* h = dlopen(p.UTF8String, RTLD_NOLOAD | RTLD_LAZY);
    if (h) {
      if (!gApiLoaded) {
        const char* missing = nullptr;
        if (!il2::load(h, &missing)) {
          static char msg[160]; snprintf(msg, sizeof msg, "IL2CPP export not found: %s", missing ? missing : "?");
          SXInstallOverlay(msg, true); return;
        }
        gApiLoaded = true;
      }
      Il2CppDomain* dom = il2::A.domain_get();
      if (dom && UIApplication.sharedApplication.windows.count > 0 && model::findClass("Cards.Game", "ActiveGame")) {
        il2::A.thread_attach(dom);
        SXInstallOverlay("ok", false);
        return;
      }
    }
    if (n < 900) tick(n + 1);
    else SXInstallOverlay("game classes never appeared (wrong game version?)", true);
  });
}

__attribute__((constructor)) static void sx_init(void) {
  dispatch_async(dispatch_get_main_queue(), ^{ tick(0); });
}
