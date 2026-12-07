export async function publishDrawing(sectionPath: string, png: ArrayBuffer) {
  const site =
    typeof sectionPath === "string" &&
    /^\/sites\/([^/]+)\/.+\.one$/i.exec(sectionPath);
  if (!site || sectionPath.length > 2048) {
    throw new Error(
      "Enter a SharePoint section path beginning with /sites/ and ending in .one.",
    );
  }
  if (
    !(png instanceof ArrayBuffer) ||
    !png.byteLength ||
    png.byteLength > 32 * 1024 * 1024
  ) {
    throw new Error("The canvas image must be smaller than 32 MiB.");
  }
  const url = new URL("http://127.0.0.1:4179/api/publish-drawing");
  url.search = new URLSearchParams({
    site: `/sites/${site[1]}`,
    path: sectionPath,
  }).toString();
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "image/png" },
    body: png,
    redirect: "error",
    signal: AbortSignal.timeout(180_000),
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new Error(
        "The export timed out. Check the SharePoint folder for the copy before retrying.",
      );
    }
    throw new Error("Could not reach OneNote Explorer at 127.0.0.1:4179.");
  });
  if (response.status === 404 || response.status === 403) {
    throw new Error(
      "Run the updated OneNote Explorer on this Mac to export drawings.",
    );
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "OneNote export failed.");
  const link = new URL(result.href);
  if (
    link.protocol !== "https:" ||
    !/^[a-z\d-]+\.sharepoint\.com$/i.test(link.hostname) ||
    link.username ||
    link.password ||
    link.port ||
    typeof result.name !== "string"
  ) {
    throw new Error("OneNote Explorer returned an invalid SharePoint link.");
  }
  return { name: result.name as string, href: link.href };
}
