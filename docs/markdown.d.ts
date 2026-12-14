/** Bun embeds handbook pages in the Electron main process. */
declare module "*.md" {
  const text: string;
  export default text;
}
