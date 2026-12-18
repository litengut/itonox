import { build, type Plugin } from "vite";

// Bundle the browser sandbox lazily, using the host app's Solid and CSS configuration.
export function portableNote(): Plugin {
  return {
    name: "portable-note",
    resolveId(id) {
      if (id === "virtual:portable-note") return "\0" + id;
    },
    async load(id) {
      if (id !== "\0virtual:portable-note") return;
      const result = await build({
        mode: "portable",
        build: { write: false },
        logLevel: "error",
      });
      const output = (Array.isArray(result) ? result[0] : result) as {
        output: Array<{
          type: string;
          code?: string;
          source?: string;
          fileName: string;
        }>;
      };
      const js = output.output.find((x) => x.type === "chunk")!.code;
      const css = output.output
        .filter((x) => x.fileName.endsWith(".css"))
        .map((x) => x.source)
        .join("");
      return "export default " + JSON.stringify({ js, css });
    },
  };
}
