/** @jsxImportSource @solidjs/web */
import DOMPurify from "dompurify";
import { marked } from "marked";

/** GitHub-flavored Markdown to sanitized HTML. Images render as their alt text. */
export function markdownToHtml(text: string) {
  const html = marked.parse(text, { gfm: true, async: false }) as string;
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
