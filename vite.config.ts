import { defineConfig } from "vite-plus";

/**
 * The app's folders from the ground up (`README.md`): a file imports from its own folder and from
 * those before it, never from one after. `data` and `viewer` are one step, and so are the screens,
 * of which none imports another.
 */
const LAYERS = [["data", "viewer"], ["view"], ["ui"], ["parts"], ["screens"], ["app"], ["routes"]];

type Only = {
  "no-restricted-imports": ["error", { patterns: { group: string[]; message: string }[] }];
};

/** Imports that match any of these are refused, for this reason. */
const only = (group: string[], message: string): Only => ({
  "no-restricted-imports": ["error", { patterns: [{ group, message }] }],
});

const layers = LAYERS.map((folders, i) => {
  const above = LAYERS.slice(folders.includes("screens") ? i : i + 1).flat();
  return {
    files: folders.map((folder) => `apps/web/src/${folder}/**`),
    rules: only(
      above.flatMap((folder) => [`~/${folder}`, `~/${folder}/**`]),
      `A file under src/${folders.join(" or src/")} imports nothing from above it: ${above.join(", ")}.`,
    ),
  };
});

export default defineConfig({
  // Generated files are written by their tools in their own style.
  fmt: {
    ignorePatterns: [
      "**/routeTree.gen.ts",
      "**/convex/_generated/**",
      "**/.agents/**",
      "**/.claude/**",
      "**/AGENTS.md",
      "**/CLAUDE.md",
      "**/skills-lock.json",
      ".local/**",
    ],
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
    overrides: [
      ...layers,
      {
        // A function's file is its address, so these files hold functions and nothing shared.
        files: ["apps/web/convex/*.ts"],
        excludeFiles: ["apps/web/convex/*.test.ts", "apps/web/convex/http.ts"],
        rules: only(
          ["./*", "!./_generated", "!./lib", "!./schema"],
          "What two function files share belongs in convex/lib/.",
        ),
      },
      // convex/lib/ and, one step further down, the folders in it.
      ...["..", "../.."].map((up, i) => ({
        files: [i ? "apps/web/convex/lib/*/**" : "apps/web/convex/lib/*.ts"],
        rules: only(
          [`${up}/*`, `!${up}/_generated`, `!${up}/schema`],
          "convex/lib/ knows nothing of the function files: they import it.",
        ),
      })),
    ],
  },
  run: {
    cache: true,
  },
});
