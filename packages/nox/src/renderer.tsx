/** @jsxImportSource @solidjs/web */
import { render } from "@solidjs/web";
import { createAppServices } from "@nox/store/store";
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
  const services = createAppServices({ extensions, evaluateWhen });
  return <App services={services} />;
}, document.getElementById("root")!);
