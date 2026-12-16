#include <node_api.h>
#include <cstdlib>
#include <cstring>
#include <string>

typedef void (*NoxMapEventCallback)(const char *json, const void *userData);

extern "C" {
void *nox_map_create(void *parentViewPtr, NoxMapEventCallback callback, const void *userData);
void nox_map_set_frame(void *handle, double x, double y, double width, double height, double cornerRadius);
void nox_map_set_visible(void *handle, bool visible);
void nox_map_set_notes(void *handle, const char *json);
void nox_map_set_appearance(void *handle, const char *mode);
void nox_map_set_map_type(void *handle, const char *mode);
void nox_map_fit_all(void *handle);
void nox_map_focus_note(void *handle, const char *noteId);
void nox_map_destroy(void *handle);
}

namespace {

struct MapInstance {
  void *swiftHandle = nullptr;
  napi_threadsafe_function tsfn = nullptr;
};

void callJsEvent(napi_env env, napi_value jsCallback, void * /*context*/, void *data) {
  char *json = static_cast<char *>(data);
  if (env != nullptr && jsCallback != nullptr && json != nullptr) {
    napi_value undefinedVal;
    napi_get_undefined(env, &undefinedVal);
    napi_value arg;
    napi_create_string_utf8(env, json, NAPI_AUTO_LENGTH, &arg);
    napi_call_function(env, undefinedVal, jsCallback, 1, &arg, nullptr);
  }
  free(json);
}

void onSwiftMapEvent(const char *json, const void *userData) {
  if (!json || !userData) return;
  auto *inst = static_cast<const MapInstance *>(userData);
  if (!inst->tsfn) return;
  char *copy = strdup(json);
  if (!copy) return;
  if (napi_call_threadsafe_function(inst->tsfn, copy, napi_tsfn_nonblocking) != napi_ok) {
    free(copy);
  }
}

void destroyInstance(MapInstance *inst) {
  if (!inst) return;
  if (inst->swiftHandle) {
    nox_map_destroy(inst->swiftHandle);
    inst->swiftHandle = nullptr;
  }
  if (inst->tsfn) {
    napi_release_threadsafe_function(inst->tsfn, napi_tsfn_abort);
    inst->tsfn = nullptr;
  }
}

void finalizeInstance(napi_env /*env*/, void *data, void * /*hint*/) {
  auto *inst = static_cast<MapInstance *>(data);
  destroyInstance(inst);
  delete inst;
}

MapInstance *unwrapInstance(napi_env env, napi_value val) {
  void *ptr = nullptr;
  if (napi_get_value_external(env, val, &ptr) != napi_ok || !ptr) {
    napi_throw_type_error(env, nullptr, "Expected a valid map handle.");
    return nullptr;
  }
  return static_cast<MapInstance *>(ptr);
}

std::string getUtf8String(napi_env env, napi_value val) {
  size_t len = 0;
  if (napi_get_value_string_utf8(env, val, nullptr, 0, &len) != napi_ok) {
    return {};
  }
  std::string out(len, '\0');
  if (len > 0) {
    napi_get_value_string_utf8(env, val, out.data(), len + 1, &len);
  }
  return out;
}

napi_value jsCreate(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1) {
    napi_throw_type_error(env, nullptr, "Expected nativeWindowHandle Buffer.");
    return nullptr;
  }

  void *bufData = nullptr;
  size_t bufLen = 0;
  if (napi_get_buffer_info(env, argv[0], &bufData, &bufLen) != napi_ok || bufLen < sizeof(void *)) {
    napi_throw_type_error(env, nullptr, "First argument must be a BrowserWindow native handle Buffer.");
    return nullptr;
  }

  void *parentViewPtr = *reinterpret_cast<void **>(bufData);
  auto *inst = new MapInstance();

  if (argc >= 2) {
    napi_valuetype cbType = napi_undefined;
    napi_typeof(env, argv[1], &cbType);
    if (cbType == napi_function) {
      napi_value resourceName;
      napi_create_string_utf8(env, "NoxAppleMapsEvent", NAPI_AUTO_LENGTH, &resourceName);
      napi_create_threadsafe_function(
          env,
          argv[1],
          nullptr,
          resourceName,
          0,
          1,
          nullptr,
          nullptr,
          nullptr,
          callJsEvent,
          &inst->tsfn);
    }
  }

  inst->swiftHandle = nox_map_create(parentViewPtr, onSwiftMapEvent, inst);
  if (!inst->swiftHandle) {
    destroyInstance(inst);
    delete inst;
    napi_throw_error(env, nullptr, "Failed to create native Apple Maps view.");
    return nullptr;
  }

  napi_value external;
  napi_create_external(env, inst, finalizeInstance, nullptr, &external);
  return external;
}

napi_value jsSetFrame(napi_env env, napi_callback_info info) {
  size_t argc = 6;
  napi_value argv[6];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 5) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  double x = 0, y = 0, w = 0, h = 0, radius = 0;
  napi_get_value_double(env, argv[1], &x);
  napi_get_value_double(env, argv[2], &y);
  napi_get_value_double(env, argv[3], &w);
  napi_get_value_double(env, argv[4], &h);
  if (argc >= 6) napi_get_value_double(env, argv[5], &radius);

  nox_map_set_frame(inst->swiftHandle, x, y, w, h, radius);
  return nullptr;
}

napi_value jsSetVisible(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  bool visible = false;
  napi_get_value_bool(env, argv[1], &visible);
  nox_map_set_visible(inst->swiftHandle, visible);
  return nullptr;
}

napi_value jsSetNotes(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  std::string json = getUtf8String(env, argv[1]);
  nox_map_set_notes(inst->swiftHandle, json.c_str());
  return nullptr;
}

napi_value jsSetAppearance(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  std::string mode = getUtf8String(env, argv[1]);
  nox_map_set_appearance(inst->swiftHandle, mode.c_str());
  return nullptr;
}

napi_value jsSetMapType(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  std::string mode = getUtf8String(env, argv[1]);
  nox_map_set_map_type(inst->swiftHandle, mode.c_str());
  return nullptr;
}

napi_value jsFitAll(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  nox_map_fit_all(inst->swiftHandle);
  return nullptr;
}

napi_value jsFocusNote(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 2) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst || !inst->swiftHandle) return nullptr;

  std::string noteId = getUtf8String(env, argv[1]);
  nox_map_focus_note(inst->swiftHandle, noteId.c_str());
  return nullptr;
}

napi_value jsDestroy(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc < 1) return nullptr;
  auto *inst = unwrapInstance(env, argv[0]);
  if (!inst) return nullptr;

  destroyInstance(inst);
  return nullptr;
}

napi_value init(napi_env env, napi_value exports) {
  napi_property_descriptor props[] = {
      {"create", nullptr, jsCreate, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setFrame", nullptr, jsSetFrame, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setVisible", nullptr, jsSetVisible, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setNotes", nullptr, jsSetNotes, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setAppearance", nullptr, jsSetAppearance, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"setMapType", nullptr, jsSetMapType, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"fitAll", nullptr, jsFitAll, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"focusNote", nullptr, jsFocusNote, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"destroy", nullptr, jsDestroy, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof(props) / sizeof(props[0]), props);
  return exports;
}

}  // namespace

NAPI_MODULE_INIT() {
  return init(env, exports);
}
