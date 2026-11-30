import { describe, expect, test } from "vite-plus/test";
import { agentOf, topFrame } from "../src/lib/errors.js";

describe("what an error report says about where", () => {
  test("the top frame of Chrome's stack, without the site", () => {
    const stack = [
      "TypeError: Cannot read properties of undefined (reading 'id')",
      "    at Today (https://kiming.vincentmay.com/static/_app.index-Dx1.js:1:2345)",
      "    at renderWithHooks (https://kiming.vincentmay.com/static/vendor-abc.js:8:100)",
    ].join("\n");
    expect(topFrame(stack)).toBe("Today /static/_app.index-Dx1.js:1:2345");
  });

  test("the top frame of Safari's stack", () => {
    const stack = "Today@https://kiming.vincentmay.com/static/_app.index-Dx1.js:1:2345\nx@y";
    expect(topFrame(stack)).toBe("Today /static/_app.index-Dx1.js:1:2345");
  });

  test("a frame without a name, and a stack with none", () => {
    expect(topFrame("Error\n    at https://kiming.test/static/a.js?v=1:3:4")).toBe(
      "/static/a.js:3:4",
    );
    expect(topFrame(undefined)).toBe("");
    expect(topFrame("just words")).toBe("");
  });
});

describe("what an error report says about the browser", () => {
  test("a family, a major version and a system, and nothing finer", () => {
    expect(
      agentOf(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari 18 iOS");
    expect(
      agentOf(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36",
      ),
    ).toBe("Chrome 131 Android");
    expect(
      agentOf(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      ),
    ).toBe("Edge 131 Windows");
    expect(
      agentOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15"),
    ).toBe("Web view iOS");
  });
});
