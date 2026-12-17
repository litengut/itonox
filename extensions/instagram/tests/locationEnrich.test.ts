import { afterEach, describe, expect, it, vi } from "vitest";
import {
  enrichLocations,
  extractGoogleMapsPhotoUrls,
  normalizeGoogleMapsPhotoUrl,
} from "../src/main/locationEnrich";

describe("Google Maps place photo extraction", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes and upgrades googleusercontent photo URLs to 800x600", () => {
    expect(
      normalizeGoogleMapsPhotoUrl(
        "https://lh3.googleusercontent.com/grass-cs/AL4_8WjM8H-40hL0X71Opg",
      ),
    ).toBe(
      "https://lh3.googleusercontent.com/grass-cs/AL4_8WjM8H-40hL0X71Opg=w800-h600-k-no",
    );

    expect(
      normalizeGoogleMapsPhotoUrl(
        "https://lh5.googleusercontent.com/p/AF1QipN123\\u003dw86-h86-k-no",
      ),
    ).toBe("https://lh5.googleusercontent.com/p/AF1QipN123=w800-h600-k-no");
  });

  it("extracts place photos and skips user avatars", () => {
    const body = `)]}'
      ["https://lh6.googleusercontent.com/-XIse2KgTNSE/AAAAAAAAAAI/AAAAAAAAAAA/aaD9davpJlU/s44-p-k-no-ns-nd/photo.jpg",
       "https://lh3.googleusercontent.com/ogw/default-user",
       "https://lh3.googleusercontent.com/grass-cs/AL4_8WjM8H-40hL0X71Opg",
       "https://lh3.googleusercontent.com/grass-cs/AL4_8WjM8H-40hL0X71Opg\\u003dw408-h240-k-no",
       "https://lh5.googleusercontent.com/p/AF1QipTestPhoto"]`;

    expect(extractGoogleMapsPhotoUrls(body)).toEqual([
      "https://lh3.googleusercontent.com/grass-cs/AL4_8WjM8H-40hL0X71Opg=w800-h600-k-no",
      "https://lh5.googleusercontent.com/p/AF1QipTestPhoto=w800-h600-k-no",
    ]);
  });

  it("replaces an existing location imageUrl with the Google Maps place photo saved as a shared asset", async () => {
    const fakeJpeg = new Uint8Array(2048).fill(0xff);
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("google.com/search?tbm=map")) {
        return new Response(
          `["https://lh3.googleusercontent.com/grass-cs/AL4_8WPlacePhoto"]`,
          { status: 200 },
        );
      }
      if (url.startsWith("https://lh3.googleusercontent.com/grass-cs/AL4_8WPlacePhoto")) {
        return new Response(fakeJpeg, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const saveSharedAsset = vi.fn(async () => "deadbeef.jpg");
    const [result] = await enrichLocations(
      [
        {
          name: "Cafe de Flore",
          city: "Paris",
          country: "France",
          lat: 48.854,
          lng: 2.3325,
          mapsUrl: "https://www.google.com/maps/search/?api=1&query=Cafe+de+Flore",
          imageUrl: "https://example.com/old-image.jpg",
        },
      ],
      [],
      new AbortController().signal,
      saveSharedAsset,
    );

    expect(result?.imageUrl).toBe("itonox://assets/deadbeef.jpg");
    expect(saveSharedAsset).toHaveBeenCalledTimes(1);
  });
});
