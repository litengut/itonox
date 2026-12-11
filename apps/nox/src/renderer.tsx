/** @jsxImportSource @solidjs/web */
import { render } from "@solidjs/web";
import { App } from "./App";
import { installRendererLogging } from "./app/log";

installRendererLogging();

render(() => <App />, document.getElementById("root")!);
