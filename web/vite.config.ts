import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  publicDir: false,
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    // Three.js is most of the page and is loaded from this computer.
    chunkSizeWarningLimit: 1200,
    // The bundled libraries' licences have to travel with them.
    license: { fileName: "licenses.md" },
  },
});
