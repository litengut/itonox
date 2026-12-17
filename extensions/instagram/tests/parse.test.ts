import { describe, expect, it } from "vitest";
import {
  appendReelToLocationMarkdown,
  buildGoogleMapsUrl,
  buildInstagramNoteMarkdown,
  buildLocationNoteMarkdown,
  buildLocationNoteTags,
  buildNoteTags,
  formatCoordinates,
  inferLocationType,
  normalizeInstagramUrl,
  normalizeLocationType,
  parseAnalysisJson,
  parseInstagramApiItem,
  parseInstagramExportJson,
  shortcodeToMediaId,
  toLocationMeta,
} from "../src/parse";
import type { AnalyzedLocation, InstagramSavedPost } from "../src/types";

describe("instagram parse utilities", () => {
  it("normalizes /reels/, /reel/, /p/, and /user/reel/ URLs to canonical permalinks", () => {
    expect(
      normalizeInstagramUrl("https://www.instagram.com/reels/Dd9sFhsJsbN/"),
    ).toEqual({
      shortcode: "Dd9sFhsJsbN",
      kind: "reel",
      url: "https://www.instagram.com/reel/Dd9sFhsJsbN/",
    });
    expect(
      normalizeInstagramUrl("https://instagram.com/someuser/reel/Dd9sFhsJsbN/?igsh=abc"),
    ).toEqual({
      shortcode: "Dd9sFhsJsbN",
      kind: "reel",
      url: "https://www.instagram.com/reel/Dd9sFhsJsbN/",
    });
    expect(
      normalizeInstagramUrl("https://www.instagram.com/p/C8x123AbC_/"),
    ).toEqual({
      shortcode: "C8x123AbC_",
      kind: "p",
      url: "https://www.instagram.com/p/C8x123AbC_/",
    });
  });

  it("converts shortcodes to numeric media IDs", () => {
    expect(shortcodeToMediaId("B")).toBe("1");
    expect(shortcodeToMediaId("Dd9sFhsJsbN")).toMatch(/^\d+$/);
  });

  it("parses Instagram saved API items with native location", () => {
    const post = parseInstagramApiItem(
      {
        media: {
          pk: "123456",
          code: "Dd9sFhsJsbN",
          product_type: "clips",
          caption: { text: "Best ramen in Shibuya!" },
          user: { username: "foodguide", full_name: "Food Guide" },
          video_versions: [{ url: "https://cdn.example/video.mp4" }],
          image_versions2: { candidates: [{ url: "https://cdn.example/poster.jpg" }] },
          location: {
            name: "Ichiran Shibuya",
            city: "Tokyo",
            lat: 35.6612,
            lng: 139.7011,
          },
        },
      },
      "Tokyo Trip",
    );

    expect(post).not.toBeNull();
    expect(post!.url).toBe("https://www.instagram.com/reel/Dd9sFhsJsbN/");
    expect(post!.author).toBe("foodguide");
    expect(post!.collection).toBe("Tokyo Trip");
    expect(post!.nativeLocation?.name).toBe("Ichiran Shibuya");
    expect(post!.nativeLocation?.lat).toBe(35.6612);
  });

  it("parses Instagram export saved_posts.json", () => {
    const entries = parseInstagramExportJson({
      saved_saved_media: [
        {
          title: "creator1",
          string_map_data: {
            "Saved on": {
              href: "https://www.instagram.com/reels/Dd9sFhsJsbN/",
              timestamp: 1734000000,
            },
          },
        },
      ],
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].shortcode).toBe("Dd9sFhsJsbN");
    expect(entries[0].author).toBe("creator1");
  });

  it("builds Reel Markdown with wiki-linked locations and Location notes with coordinates & preview image", () => {
    const post: InstagramSavedPost = {
      mediaId: "123",
      shortcode: "Dd9sFhsJsbN",
      url: "https://www.instagram.com/reel/Dd9sFhsJsbN/",
      kind: "reel",
      mediaType: "video",
      caption: "Hidden coffee gem in Tokyo + my favorite travel grinder",
      author: "coffee_travel",
      collection: "Japan",
      imageUrls: ["https://cdn.example/cover.jpg"],
      topComments: [
        { author: "barista_ken", text: "It's Koffee Mameya in Omotesando!", likes: 42 },
      ],
    };

    const analysis = parseAnalysisJson(
      JSON.stringify({
        title: "Koffee Mameya Tokyo",
        summary: "Specialty coffee bar in Omotesando with a great hand grinder recommendation.",
        category: "place",
        keyPoints: ["Order the tasting flight", "Arrive early before the line"],
        locations: [
          {
            name: "Koffee Mameya",
            city: "Tokyo",
            country: "Japan",
            address: "4-15-3 Jingumae, Shibuya",
            lat: 35.66543,
            lng: 139.71024,
            description: "Minimalist specialty coffee counter in Omotesando.",
            reelNotes: "Recommended the seasonal Ethiopian pour-over flight.",
            imageUrl: "https://images.example/koffee-mameya.jpg",
          },
        ],
        products: [
          {
            name: "Comandante C40 MK4",
            brand: "Comandante",
            price: "$275",
            description: "High-precision manual coffee grinder.",
            links: [{ label: "Official Site", url: "https://comandantegrinder.com/" }],
          },
        ],
        tags: ["coffee", "tokyo"],
      }),
      post,
    );

    const reelMd = buildInstagramNoteMarkdown(post, analysis, "Try the Ethiopian pour-over here.");
    expect(reelMd).toContain("```instagram\nurl: https://www.instagram.com/reel/Dd9sFhsJsbN/");
    expect(reelMd).toContain("[[Koffee Mameya]] — Tokyo, Japan");
    expect(reelMd).toContain("https://www.google.com/maps/search/?api=1&query=");
    expect(reelMd).toContain("`35.66543, 139.71024`");
    expect(reelMd).toContain("**Comandante C40 MK4** (Comandante) — $275");
    expect(reelMd).toContain("### Audio Transcript");
    expect(reelMd).toContain("### Top Comments");
    expect(reelMd).toContain("- **@barista_ken**: It's Koffee Mameya in Omotesando! *(42 likes)*");

    const loc: AnalyzedLocation = analysis.locations[0];
    expect(formatCoordinates(loc.lat, loc.lng)).toBe("35.66543, 139.71024");
    expect(toLocationMeta(loc).coordinates).toBe("35.66543, 139.71024");
    expect(buildLocationNoteTags(loc)).toContain("location");
    expect(buildNoteTags(post, analysis)).toContain("instagram");

    const locMd = buildLocationNoteMarkdown(loc, analysis.title, post.author);
    expect(locMd).toContain("```image\nurl: https://images.example/koffee-mameya.jpg");
    expect(locMd).toContain("## Description");
    expect(locMd).toContain("Minimalist specialty coffee counter in Omotesando.");
    expect(locMd).toContain("## Mentioned in Reels");
    expect(locMd).toContain(
      "- [[Koffee Mameya Tokyo]] (@coffee_travel) — Recommended the seasonal Ethiopian pour-over flight.",
    );

    // Appending the same Reel is idempotent; appending a second Reel adds a new bullet.
    expect(appendReelToLocationMarkdown(locMd, loc, analysis.title, post.author)).toBe(locMd);
    const updated = appendReelToLocationMarkdown(
      locMd,
      { ...loc, reelNotes: "Best matcha latte nearby too." },
      "Omotesando Coffee Walk",
      "tokyo_eats",
    );
    expect(updated).toContain(
      "- [[Omotesando Coffee Walk]] (@tokyo_eats) — Best matcha latte nearby too.",
    );
  });

  it("builds fallback Google Maps URLs cleanly", () => {
    expect(buildGoogleMapsUrl({ name: "Café Kitsuné", city: "Paris" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Kitsun%C3%A9%2C%20Paris",
    );
  });

  it("preserves locations and products when local LLMs emit null fields or string coordinates", () => {
    const post: InstagramSavedPost = {
      mediaId: "999",
      shortcode: "AbCdEf12345",
      url: "https://www.instagram.com/reel/AbCdEf12345/",
      kind: "reel",
      mediaType: "video",
      caption: "Great bakery in Berlin",
      author: "berlin_food",
      imageUrls: [],
    };
    const analysis = parseAnalysisJson(
      JSON.stringify({
        title: "Zeit für Brot Berlin",
        summary: "Cinnamon rolls in Mitte.",
        category: "place",
        keyPoints: ["Get the Schnecke"],
        locations: [
          {
            name: "Zeit für Brot",
            city: "Berlin",
            country: null,
            address: null,
            lat: "52.5271",
            lng: "13.4098",
            mapsUrl: null,
            description: "Organic bakery famous for cinnamon rolls.",
            reelNotes: null,
            imageUrl: null,
          },
        ],
        products: [
          {
            name: "V60 Dripper",
            brand: null,
            price: null,
            description: "Ceramic pour-over",
            links: null,
          },
        ],
        tags: ["berlin", "bakery"],
        needsWebSearch: null,
      }),
      post,
    );

    expect(analysis.locations).toHaveLength(1);
    expect(analysis.locations[0].name).toBe("Zeit für Brot");
    expect(analysis.locations[0].type).toBe("cafe");
    expect(toLocationMeta(analysis.locations[0]).type).toBe("cafe");
    expect(analysis.locations[0].lat).toBe(52.5271);
    expect(analysis.locations[0].lng).toBe(13.4098);
    expect(analysis.locations[0].mapsUrl).toContain("google.com/maps/search");
    expect(analysis.products).toHaveLength(1);
    expect(analysis.products[0].name).toBe("V60 Dripper");
  });

  it("normalizes and infers location types for AI-analyzed and existing location notes", () => {
    expect(normalizeLocationType("restaurant")).toBe("restaurant");
    expect(normalizeLocationType("Coffee Shop")).toBe("cafe");
    expect(normalizeLocationType("Cocktail Bar")).toBe("bar");
    expect(normalizeLocationType("Museum")).toBe("activity");
    expect(normalizeLocationType("unknown-xyz")).toBeUndefined();

    expect(
      inferLocationType({
        name: "Ichiran Ramen",
        description: "Late night tonkotsu ramen spot.",
      }),
    ).toBe("restaurant");
    expect(
      inferLocationType({
        name: "TeamLab Planets",
        description: "Immersive digital art museum and interactive experience.",
      }),
    ).toBe("activity");
    expect(
      inferLocationType({
        name: "Senso-ji",
        description: "Historic Buddhist temple in Asakusa.",
      }),
    ).toBe("landmark");
    expect(
      inferLocationType({
        name: "Mystery Place",
        tags: ["instagram", "tokyo", "restaurant"],
      }),
    ).toBe("restaurant");
    expect(inferLocationType({ name: "Some Generic Place" })).toBe("other");
  });
});
