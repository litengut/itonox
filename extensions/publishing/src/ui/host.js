// Runs in the exported document. Note code only runs in the opaque child.
const { runtime, render, site } = JSON.parse(
  document.querySelector("#payload").textContent,
);
const frame = document.querySelector("iframe"),
  status = document.querySelector("output");
const key = "nox:" + site;
let state = { local: {}, property: {} };
try {
  state = JSON.parse(localStorage.getItem(key)) || state;
} catch {}
const { port1, port2 } = new MessageChannel();
port1.onmessage = ({ data }) => {
  if (data.type === "ready") {
    render.snapshot.localState = state.local;
    render.properties = { ...render.properties, ...state.property };
    port1.postMessage(render);
  } else if (data.type === "error") status.textContent = data.message;
  else if (data.type === "action") {
    const a = data.action;
    if (a.type !== "local" && a.type !== "property") {
      status.textContent = "This action requires the desktop notebook.";
      return;
    }
    const name = a.type === "local" ? a.key : a.id;
    const value = JSON.parse(a.json);
    state[a.type] = { ...state[a.type], [name]: value };
    if (a.type === "property")
      port1.postMessage({
        type: "properties",
        acknowledged: a.revision,
        partial: true,
        values: { [name]: value },
      });
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {
      status.textContent = "Storage unavailable. Changes last until reload.";
    }
  }
};
frame.onload = () =>
  frame.contentWindow.postMessage({ type: "itonox-sandbox-connect" }, "*", [
    port2,
  ]);
frame.srcdoc = runtime;
