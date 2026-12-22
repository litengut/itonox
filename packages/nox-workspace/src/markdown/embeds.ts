import { defineExtensionPoint, unique } from "@nox/core/extensions";

/**
 * A fenced code block language that renders as an element instead of code, in
 * Live and Preview modes. `parse` reads the block body (null leaves it as
 * code); `create` builds the element. Blocks stay plain code where no embed
 * is registered for their language.
 */
export type MarkdownEmbed<T = unknown> = {
  /** The fence's info string, lower case: ```instagram. */
  language: string;
  parse(body: string): T | null;
  /** `onEdit` is set in the editor: moves the cursor into the block's Markdown. */
  // Method syntax so embeds of any data type fit in the point.
  create(data: T, options: { onEdit?: () => void }): HTMLElement;
};

export const markdownPoints = {
  embeds: defineExtensionPoint<MarkdownEmbed>("markdown.embeds", {
    validate: unique("embed language", (item) => item.language),
  }),
};

export type ImageEmbedData = {
  url: string;
  alt?: string;
  caption?: string;
};

/** Parse the body of a ```image fenced block (used for location preview images). */
export function parseImageEmbed(body: string): ImageEmbedData | null {
  let url = "";
  let alt: string | undefined;
  let caption: string | undefined;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon > 0 && !line.startsWith("http")) {
      const key = line.slice(0, colon).trim().toLowerCase();
      const value = line.slice(colon + 1).trim();
      if (key === "url" && value) url = value;
      else if (key === "alt" && value) alt = value;
      else if (key === "caption" && value) caption = value;
    } else if (!url && /^https?:\/\//i.test(line)) {
      url = line;
    }
  }
  if (/^(?:nox|itonox):\/\/assets\/[0-9a-f]{64}\.[a-z0-9]{1,8}$/i.test(url)) {
    return { url, alt, caption };
  }
  if (/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(url)) {
    return { url, alt, caption };
  }
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    return { url: new URL(url).href, alt, caption };
  } catch {
    return null;
  }
}

/** Inline preview image card for Markdown Live & Preview modes. */
export function createImageEmbedElement(
  embed: ImageEmbedData,
  options: { onEdit?: () => void } = {},
): HTMLElement {
  const figure = document.createElement("figure");
  figure.className = "md-img-card";

  const img = document.createElement("img");
  img.className = "md-img-preview";
  img.src = embed.url;
  img.alt = embed.alt || embed.caption || "Preview image";
  img.loading = "lazy";
  img.referrerPolicy = "no-referrer";
  img.onerror = () => {
    figure.classList.add("md-img-failed");
  };
  figure.appendChild(img);

  if (embed.caption || options.onEdit) {
    const bar = document.createElement("figcaption");
    bar.className = "md-img-caption";
    const text = document.createElement("span");
    text.textContent = embed.caption || embed.alt || "";
    bar.appendChild(text);
    if (options.onEdit) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "md-img-btn";
      editBtn.textContent = "Edit";
      editBtn.onmousedown = (event) => {
        event.preventDefault();
        event.stopPropagation();
        options.onEdit?.();
      };
      bar.appendChild(editBtn);
    }
    figure.appendChild(bar);
  }

  return figure;
}

/** Preview images (location notes): built in, since they are plain images. */
export const imageEmbed: MarkdownEmbed<ImageEmbedData> = {
  language: "image",
  parse: parseImageEmbed,
  create: createImageEmbedElement,
};

/** The embed for a fence language: the built-in one, else a contribution. */
export function embedFor(language: string): MarkdownEmbed | undefined {
  if (language === imageEmbed.language) return imageEmbed;
  return markdownPoints.embeds.items().find((embed) => embed.language === language);
}
