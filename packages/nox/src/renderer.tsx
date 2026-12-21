/** @jsxImportSource @solidjs/web */
import { render } from "@solidjs/web";
import { createAppStore } from "@nox/store/store";
import { evaluateWhen } from "@nox/query/when";
import { extensions } from "./extensions";
import { App } from "./App";
import { installRendererLogging } from "@nox/core/log";
import { warmLastEditor } from "./shell/warmEditor";

installRendererLogging();
warmLastEditor();

// Own the extension host for the lifetime of the renderer. Refreshing App
// must not install a second host against the same contribution registries.
render(() => {
  const app = createAppStore({ extensions, evaluateWhen });
  return <App app={app} />;
}, document.getElementById("root")!);
