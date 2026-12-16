import { itonox } from "@itonox/core/bridge";

export type InstagramEmbedData = {
  url: string;
  shortcode: string;
  kind: "reel" | "p";
  author?: string;
  title?: string;
};

type ResolvedInstagramMedia = {
  videoUrl?: string;
  imageUrl?: string;
  embedUrl: string;
  error?: string;
};

const shortcodePattern =
  /^https?:\/\/(?:www\.)?instagram\.com\/(?:(reels?|p|tv)\/([A-Za-z0-9_-]+)|[^/]+\/(reels?|p)\/([A-Za-z0-9_-]+))/i;

/** Parse an Instagram Reel/post URL into its canonical permalink and shortcode. */
export function parseInstagramUrl(
  raw: string,
): Pick<InstagramEmbedData, "url" | "shortcode" | "kind"> | null {
  const trimmed = raw.trim();
  const match = shortcodePattern.exec(trimmed);
  if (!match) return null;
  const rawKind = (match[1] ?? match[3] ?? "p").toLowerCase();
  const shortcode = match[2] ?? match[4];
  if (!shortcode) return null;
  const kind: "reel" | "p" = rawKind.startsWith("reel") ? "reel" : "p";
  return {
    shortcode,
    kind,
    url: `https://www.instagram.com/${kind}/${shortcode}/`,
  };
}

/** Parse the body of a ```instagram fenced block. */
export function parseInstagramEmbed(body: string): InstagramEmbedData | null {
  let url = "";
  let author: string | undefined;
  let title: string | undefined;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon > 0 && !line.startsWith("http")) {
      const key = line.slice(0, colon).trim().toLowerCase();
      const value = line.slice(colon + 1).trim();
      if (key === "url" && value) url = value;
      else if (key === "author" && value) author = value;
      else if (key === "title" && value) title = value;
    } else if (!url && /^https?:\/\//i.test(line)) {
      url = line;
    }
  }
  const parsed = parseInstagramUrl(url);
  if (!parsed) return null;
  return { ...parsed, author, title };
}

/**
 * Interactive Instagram video embed card. Streams on demand via the Instagram
 * extension's authenticated session (zero MP4 files stored on disk) or falls
 * back to Instagram's official `/embed/` player.
 */
export function createInstagramEmbedElement(
  embed: InstagramEmbedData,
  options: { onEdit?: () => void } = {},
): HTMLElement {
  const card = document.createElement("div");
  card.className = "md-ig-card";

  const header = document.createElement("div");
  header.className = "md-ig-header";

  const meta = document.createElement("div");
  meta.className = "md-ig-meta";

  const badge = document.createElement("span");
  badge.className = "md-ig-badge";
  badge.textContent = embed.kind === "reel" ? "Instagram Reel" : "Instagram Post";
  meta.appendChild(badge);

  if (embed.author) {
    const author = document.createElement("span");
    author.className = "md-ig-author";
    author.textContent = embed.author.startsWith("@")
      ? embed.author
      : `@${embed.author}`;
    meta.appendChild(author);
  }
  header.appendChild(meta);

  const actions = document.createElement("div");
  actions.className = "md-ig-actions";

  const openLink = document.createElement("a");
  openLink.className = "md-ig-link";
  openLink.href = embed.url;
  openLink.target = "_blank";
  openLink.rel = "noreferrer";
  openLink.textContent = "Open on Instagram ↗";
  openLink.onmousedown = (event) => event.stopPropagation();
  actions.appendChild(openLink);

  if (options.onEdit) {
    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "md-ig-btn-ghost";
    editBtn.textContent = "Edit";
    editBtn.onmousedown = (event) => {
      event.preventDefault();
      event.stopPropagation();
      options.onEdit?.();
    };
    actions.appendChild(editBtn);
  }
  header.appendChild(actions);
  card.appendChild(header);

  const stage = document.createElement("div");
  stage.className = "md-ig-stage";

  const controls = document.createElement("div");
  controls.className = "md-ig-placeholder";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "md-ig-play";
  playBtn.textContent =
    embed.kind === "reel" ? "▶ Play Reel" : "▶ Load Instagram Media";

  const embedBtn = document.createElement("button");
  embedBtn.type = "button";
  embedBtn.className = "md-ig-btn-ghost";
  embedBtn.textContent = "Use Instagram embed";

  const status = document.createElement("div");
  status.className = "md-ig-status";
  status.textContent = "Streams directly from Instagram · no local MP4 saved";

  const mountIframe = (embedUrl: string) => {
    stage.replaceChildren();
    const iframe = document.createElement("iframe");
    iframe.className = "md-ig-iframe";
    iframe.src = embedUrl;
    iframe.setAttribute("allowfullscreen", "true");
    iframe.setAttribute("loading", "lazy");
    iframe.setAttribute("referrerpolicy", "no-referrer");
    stage.appendChild(iframe);
  };

  embedBtn.onmousedown = (event) => event.stopPropagation();
  embedBtn.onclick = (event) => {
    event.stopPropagation();
    mountIframe(`https://www.instagram.com/${embed.kind}/${embed.shortcode}/embed/`);
  };

  playBtn.onmousedown = (event) => event.stopPropagation();
  playBtn.onclick = async (event) => {
    event.stopPropagation();
    playBtn.disabled = true;
    status.textContent = "Loading stream from Instagram…";
    const fallbackEmbed = `https://www.instagram.com/${embed.kind}/${embed.shortcode}/embed/`;
    try {
      if (!itonox.ext?.invoke) {
        mountIframe(fallbackEmbed);
        return;
      }
      const resolved = (await itonox.ext.invoke(
        "instagram",
        "resolve-media",
        embed.url,
      )) as ResolvedInstagramMedia | null;
      if (resolved?.videoUrl) {
        stage.replaceChildren();
        const video = document.createElement("video");
        video.className = "md-ig-video";
        video.src = resolved.videoUrl;
        if (resolved.imageUrl) video.poster = resolved.imageUrl;
        video.controls = true;
        video.autoplay = true;
        video.playsInline = true;
        video.onerror = () => {
          mountIframe(resolved.embedUrl || fallbackEmbed);
        };
        stage.appendChild(video);
        return;
      }
      if (resolved?.imageUrl) {
        stage.replaceChildren();
        const img = document.createElement("img");
        img.className = "md-ig-image";
        img.src = resolved.imageUrl;
        img.alt = embed.title || "Instagram post";
        stage.appendChild(img);
        return;
      }
      mountIframe(resolved?.embedUrl || fallbackEmbed);
    } catch {
      mountIframe(fallbackEmbed);
    }
  };

  const buttonRow = document.createElement("div");
  buttonRow.className = "md-ig-btn-row";
  buttonRow.appendChild(playBtn);
  buttonRow.appendChild(embedBtn);
  controls.appendChild(buttonRow);
  controls.appendChild(status);
  stage.appendChild(controls);
  card.appendChild(stage);

  return card;
}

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
  if (/^itonox:\/\/assets\/[0-9a-f]{64}\.[a-z0-9]{1,8}$/i.test(url)) {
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
      editBtn.className = "md-ig-btn-ghost";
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
