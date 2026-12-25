# Magic Poser Web rebuild

React interface for the supplied Magic Poser Web deployment snapshot. The project keeps the original Emscripten renderer behind `src/renderer.js`; the renderer's C/C++ source is not included.

## Run

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. WebAssembly and WebGL 2 are required.

## Build

```bash
npm run build
npm run preview
```

## Layout

- `src/App.jsx` contains the toolbar, contextual actions, catalogs, and side panels.
- `src/catalogs.js` maps thumbnails to the renderer IDs. Body and hand pose IDs are explicit and stable.
- `src/renderer.js` guards calls until the renderer is ready and reads native float vectors.
- `public/renderer/` contains the copied Emscripten loader, WASM, data package, and bridge.
- `public/catalog/` contains the local catalog thumbnails.

The renderer binaries are copied from the supplied deployment and are opaque. The scene graph, native interaction rules, and persistence format cannot be modified from this source set. Scene persistence is not exposed by the UI.
