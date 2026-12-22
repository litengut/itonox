/** @jsxImportSource @solidjs/web */
import "./interactiveSetup";
import { PreviewContext, previewAppOf } from "@nox/core/context";
import { ServicesContext, type CoreServices } from "@nox/core/extensions";
import { Shell } from "./shell/Shell";
import "./styles/tailwind.css";
import "./styles/zen.css";
import "./styles/shell.css";

export function App(props: { services: CoreServices }) {
  const services = props.services;
  return (
    <ServicesContext value={services}>
      <PreviewContext value={previewAppOf(services)}>
        <Shell />
      </PreviewContext>
    </ServicesContext>
  );
}
