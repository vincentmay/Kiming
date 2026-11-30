import { describe, expect, test } from "vite-plus/test";
import {
  commonsInfoUrl,
  commonsThumb,
  liquipediaPage,
  picturesQuery,
  readCommons,
  readPictures,
} from "../src/sources/wikidata.ts";

describe("pictures from Wikidata and Commons", () => {
  test("a Liquipedia page is named the way the wiki names it", () => {
    expect(liquipediaPage("cs2", "s1mple")).toBe("counterstrike/S1mple");
    expect(liquipediaPage("rocket-league", "Zen")).toBe("rocketleague/Zen");
    expect(liquipediaPage("chess", "Carlsen")).toBeUndefined();
  });

  test("one query asks for chess players by FIDE number and others by Liquipedia page", () => {
    const q = picturesQuery([
      { kind: "fide", id: "1503014" },
      { kind: "liquipedia", id: "counterstrike/S1mple" },
    ]);
    expect(q).toContain("wdt:P1440");
    expect(q).toContain('"1503014"');
    expect(q).toContain("wdt:P10918");
    expect(q).toContain('"counterstrike/S1mple"');
    expect(picturesQuery([])).toBe("");
  });

  test("the answer gives each key its picture's file name, the first where there are several", () => {
    const answer = {
      results: {
        bindings: [
          {
            kind: { value: "fide" },
            key: { value: "13300474" },
            image: {
              value: "http://commons.wikimedia.org/wiki/Special:FilePath/LevonAronian14a.jpg",
            },
          },
          {
            kind: { value: "fide" },
            key: { value: "2020009" },
            image: {
              value:
                "http://commons.wikimedia.org/wiki/Special:FilePath/Fabiano%20Caruana%20in%202025.jpg",
            },
          },
          {
            kind: { value: "fide" },
            key: { value: "2020009" },
            image: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Other.jpg" },
          },
        ],
      },
    };
    expect(readPictures(answer)).toEqual({
      "fide:13300474": "LevonAronian14a.jpg",
      "fide:2020009": "Fabiano Caruana in 2025.jpg",
    });
    expect(readPictures(null)).toEqual({});
  });

  test("a picture is kept with its credit, and one with no licence named is not", () => {
    expect(commonsInfoUrl(["A b.jpg"])).toContain("titles=File%3AA+b.jpg");
    const answer = {
      query: {
        normalized: [{ from: "File:A_b.jpg", to: "File:A b.jpg" }],
        pages: [
          {
            title: "File:A b.jpg",
            imageinfo: [
              {
                thumburl:
                  "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A_b.jpg/240px-A_b.jpg?utm_source=x",
                extmetadata: {
                  Artist: {
                    value: '<a href="//commons.wikimedia.org/wiki/User:X">Stev Bonhage</a>',
                  },
                  LicenseShortName: { value: "CC BY-SA 3.0" },
                },
              },
            ],
          },
          {
            title: "File:No licence.jpg",
            imageinfo: [{ thumburl: "https://upload.wikimedia.org/x.jpg", extmetadata: {} }],
          },
        ],
      },
    };
    expect(readCommons(answer)).toEqual({
      "A b.jpg": {
        // Asked for at 240 pixels, a width Wikimedia no longer serves: kept at the next one up.
        image: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/A_b.jpg/250px-A_b.jpg",
        credit: "Stev Bonhage, CC BY-SA 3.0, Wikimedia Commons",
      },
    });
  });

  test("a thumbnail is asked for at a width Wikimedia serves", () => {
    const at = (w: number) =>
      `https://upload.wikimedia.org/wikipedia/commons/thumb/d/d5/Hikaru_Nakamura_%282016%29_crop.jpg/${w}px-Hikaru_Nakamura_%282016%29_crop.jpg`;
    expect(commonsThumb(at(240))).toBe(at(250));
    expect(commonsThumb(at(250))).toBe(at(250));
    expect(commonsThumb(at(300))).toBe(at(330));
    expect(commonsThumb(at(5000))).toBe(at(3840));
    expect(commonsThumb("https://cdn-api.pandascore.co/images/player/image/1/x.png")).toBe(
      "https://cdn-api.pandascore.co/images/player/image/1/x.png",
    );
    expect(commonsInfoUrl(["A b.jpg"])).toContain("iiurlwidth=250");
  });
});
