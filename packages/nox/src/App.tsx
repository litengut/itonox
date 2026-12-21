/** @jsxImportSource @solidjs/web */
import "./interactiveSetup";
import { AppContext, PreviewContext } from "@nox/core/context";
import { ServicesContext } from "@nox/core/extensions";
import type { AppStore } from "@nox/store/types";
import { Shell } from "./shell/Shell";
import "./styles/tailwind.css";
import "./styles/zen.css";
import "./styles/shell.css";

export function App(props: { app: AppStore }) {
  const app = props.app;
  return (
    <AppContext value={app}>
      <ServicesContext value={app.services}>
        <PreviewContext value={app}>
          <Shell />
        </PreviewContext>
      </ServicesContext>
    </AppContext>
  );
}
