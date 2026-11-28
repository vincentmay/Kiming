import { describe, expect, test } from "vite-plus/test";
import { crestImage, crestOf, crestSvg } from "../src/crest.ts";
import { signatureOf } from "../src/signature.ts";

const pair = (id: string) => signatureOf({ id, country: "SE" });

describe("crests", () => {
  test("the same player always gets the same crest", () => {
    expect(crestOf("ps-player-7", pair("ps-player-7"))).toEqual(
      crestOf("ps-player-7", pair("ps-player-7")),
    );
    expect(crestImage("ps-player-7", pair("ps-player-7"))).toBe(
      crestImage("ps-player-7", pair("ps-player-7")),
    );
  });

  test("two players' crests differ in shape, not only in colour", () => {
    const shared = pair("a");
    const [a, b] = [crestOf("ps-player-1", shared), crestOf("ps-player-2", shared)];
    expect(a.angle).not.toBe(b.angle);
    expect(a.orbs[0]).not.toEqual(b.orbs[0]);
  });

  test("a crest follows its pair: a new team colour changes the colours, not the shape", () => {
    const own = crestOf("p", pair("p"));
    const worn = crestOf("p", { primary: "#3ea6ff", secondary: pair("p").primary });
    expect(worn.light).not.toBe(own.light);
    expect(worn.orbs.map((o) => [o.x, o.y, o.r])).toEqual(own.orbs.map((o) => [o.x, o.y, o.r]));
  });

  test("the lights keep off the middle, where the letters stand", () => {
    for (let i = 0; i < 200; i++) {
      for (const orb of crestOf(`p${i}`, pair(`p${i}`)).orbs) {
        expect(Math.hypot(orb.x - 50, orb.y - 50)).toBeGreaterThan(25);
      }
    }
  });

  test("a crest is a whole, round SVG with nothing but drawing in it", () => {
    const svg = crestSvg(crestOf("p", pair("p")));
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('<clipPath id="c"><circle cx="50" cy="50" r="50"/>');
    expect(svg).not.toMatch(/<(script|image|foreignObject)|href=/);
  });
});
