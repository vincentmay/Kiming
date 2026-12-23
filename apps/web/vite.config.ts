import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite-plus";
import { defineConfig } from "vite-plus";
import { unfilled } from "./src/screens/legal/operator";

/**
 * The chess engine is two files that have to sit side by side under their own names: a
 * script, and the WebAssembly it loads from next to itself. They are served as they come in
 * the package, at /stockfish/, in development and in a build alike.
 */
function engine(): Plugin {
  const bin = join(
    dirname(createRequire(import.meta.url).resolve("stockfish/package.json")),
    "bin",
  );
  const files = ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm"];
  return {
    name: "bearing-engine",
    configureServer(server) {
      server.middlewares.use("/stockfish", (request, response, next) => {
        const name = request.url?.split("?")[0]?.slice(1);
        if (!name || !files.includes(name)) return next();
        response.setHeader(
          "Content-Type",
          name.endsWith(".wasm") ? "application/wasm" : "text/javascript",
        );
        response.end(readFileSync(join(bin, name)));
      });
    },
    generateBundle() {
      for (const name of files)
        this.emitFile({
          type: "asset",
          fileName: `stockfish/${name}`,
          source: readFileSync(join(bin, name)),
        });
    },
  };
}

/**
 * The version of the store's client, put into the page: the page opens the client's connection
 * before the client's code arrives (index.html), at the address the client would open, which
 * names that version.
 */
function convexVersion(): Plugin {
  const { version } = createRequire(import.meta.url)("convex/package.json") as { version: string };
  return {
    name: "bearing-convex-version",
    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replaceAll("%CONVEX_VERSION%", version),
    },
  };
}

/**
 * A copy of the page under the name Cloudflare Pages answers unknown addresses with. With it
 * there, an address that is nothing is answered "not found" and not with the page as if all
 * were well; the addresses that are something are listed in `public/_redirects`.
 */
function notFound(): Plugin {
  // Wherever this build goes: the smoke checks build into a folder of their own.
  let out = join(import.meta.dirname, "dist");
  return {
    name: "bearing-not-found",
    apply: "build",
    configResolved(config) {
      out = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (existsSync(join(out, "index.html")))
        copyFileSync(join(out, "index.html"), join(out, "404.html"));
    },
  };
}

/**
 * The imprint and the privacy policy name who runs Kiming (src/screens/legal/operator.ts). A production
 * build with a backend is the one that is deployed, so it stops while any of those values is
 * still a placeholder. A build without a backend (CI, the smoke checks) goes on: it is never
 * deployed.
 */
function operatorFilled(): Plugin {
  return {
    name: "kiming-operator-filled",
    apply: "build",
    configResolved(config) {
      if (config.mode !== "production" || !config.env.VITE_CONVEX_URL) return;
      const missing = unfilled();
      if (missing.length)
        throw new Error(
          `The imprint is incomplete: fill in ${missing.join(", ")} in src/screens/legal/operator.ts before a production build.`,
        );
    },
  };
}

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    engine(),
    convexVersion(),
    notFound(),
    operatorFilled(),
  ],
  // `~/` is src/, wherever the import stands (tsconfig.json says the same to TypeScript).
  resolve: { alias: { "~": join(import.meta.dirname, "src") } },
  // Each build knows itself by the moment it was made; what a browser kept from another
  // build is then told apart from this one's.
  define: { __BUILD__: JSON.stringify(new Date().toISOString()) },
  build: {
    // Where the built code goes. Not `assets`: see `public/_headers` for why that address is
    // not used again.
    assetsDir: "static",
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // The libraries every page starts with (React, the router, the store's client and
            // the accounts') in a file of their own. They change only when one of them is
            // updated, so a release of the app's own code leaves the browser's copy good: it is
            // told "unchanged" and does not fetch the larger half of the code again. Before, they
            // shared a file with the app's own first code, and every release was all new.
            {
              name: "vendor",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler|convex|@convex-dev|@clerk|@tanstack|use-sync-external-store)[\\/]/,
              priority: 1,
            },
            // Kiming's own code that several pages use, by which of them use it: a page fetches
            // what it needs and little else, and pieces under 10 kB join their nearest
            // neighbour, or a first visit would fetch more than sixty files.
            {
              name: "shared",
              minShareCount: 2,
              entriesAware: true,
              entriesAwareMergeThreshold: 10_000,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5810,
    strictPort: true,
    // The shared data comes from the live site's edge, as it does for everyone else. Without
    // this each load in development read the whole world from the backend: about 10 MB, more
    // than a day of visitors. An app run against another backend sees that the snapshot is not
    // its own (`X-Store`) and asks its backend, as before.
    proxy: { "/data/": { target: "https://kiming.vincentmay.com", changeOrigin: true } },
  },
  // A build looked at locally reads the shared data from the live site's edge too (see above),
  // as it does once deployed; without it, it asked the backend for the whole world each time.
  preview: {
    port: 5811,
    strictPort: true,
    proxy: { "/data/": { target: "https://kiming.vincentmay.com", changeOrigin: true } },
  },
  // The backend's functions, and the site's own at Cloudflare, are tested in a runtime like the
  // one they run in. The site's are tested from tests/: every file in functions/ is an address.
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts", "tests/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
