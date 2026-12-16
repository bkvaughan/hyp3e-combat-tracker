import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Served from GitHub Pages at /hyp3e-combat-tracker/. Dev uses the same base
  // so the manifest's absolute paths work in both places.
  base: "/hyp3e-combat-tracker/",
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "index.html"),
        background: resolve(import.meta.dirname, "background.html"),
      },
    },
  },
  // Owlbear Rodeo loads the extension in an iframe from its own origin,
  // so the dev server has to allow that origin.
  server: { cors: { origin: "https://www.owlbear.rodeo" } },
});
