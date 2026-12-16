import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Owlbear Rodeo loads the extension in an iframe from its own origin,
  // so the dev server has to allow that origin.
  server: { cors: { origin: "https://www.owlbear.rodeo" } },
});
