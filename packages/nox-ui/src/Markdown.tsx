/** @jsxImportSource @solidjs/web */
import DOMPurify from "dompurify";
import { Marked, type MarkedExtension } from "marked";

/** GitHub-flavored Markdown to sanitized HTML. Images render as their alt text. */
export const markdownToHtml = createMarkdownRenderer();

/** Scope optional syntax to the calling feature, keeping the same sanitization. */
export function createMarkdownRenderer(...extensions: MarkedExtension[]) {
  const parser = new Marked(...extensions);
  return (text: string) =>
    sanitizeMarkdownHtml(parser.parse(text, { gfm: true, async: false }));
}

function sanitizeMarkdownHtml(html: string) {
  const clean = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });
  const template = document.createElement("template");
  template.innerHTML = clean;
  for (const image of template.content.querySelectorAll("img")) {
    const alt = document.createElement("span");
    alt.textContent = image.getAttribute("alt") ?? "";
    image.replaceWith(alt);
  }
  for (const link of template.content.querySelectorAll("a[href]")) {
    link.setAttribute("target", "_blank");
    link.setAttribute("rel", "noreferrer");
  }
  return template.innerHTML;
}

/** Rendered Markdown, styled by `.markdown-content` in styles/zen.css. */
export function Markdown(props: { text: string; class?: string }) {
  return (
    <div
      class={["markdown-content", props.class]}
      innerHTML={markdownToHtml(props.text)}
    />
  );
}
