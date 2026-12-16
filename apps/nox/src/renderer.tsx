/** @jsxImportSource @solidjs/web */
import { render } from "@solidjs/web";
import { createAppStore } from "@itonox/store/store";
import { evaluateWhen } from "@itonox/query/when";
import { extensions } from "./extensions";
import { App } from "./App";
import { installRendererLogging } from "@itonox/core/log";

installRendererLogging();

// Own the extension host for the lifetime of the renderer. Refreshing App
// must not install a second host against the same contribution registries.
render(() => {
  const app = createAppStore({ extensions, evaluateWhen });
  return <App app={app} />;
}, document.getElementById("root")!);
