# MAS-2000 Lens Holder Configurator

A browser-based tool to generate custom lens pockets for MAS-2000 lens holders using OpenCascade.js (WASM) and Three.js.

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start dev server
npm run dev

# 3. Open http://localhost:5173 in Chrome
```

## What It Does

- Loads the generic MAS-2000 STEP file
- Lets you define lens parameters (radius of curvature, thickness, diameter)
- Performs a boolean subtraction of a spherical pocket + optional axis hole
- Renders the result in 3D (Three.js)
- Exports modified geometry as STEP or STL

## Build for Production

```bash
npm run build     # outputs to /dist
npm run preview   # preview the built site
```

The `dist/` folder is a fully static site you can deploy anywhere.

## Notes

- The OpenCascade WASM binary is ~35 MB on first load (cached by browser after that)
- Boolean operations may take a few seconds on complex geometry
- The STEP file must be in `/public/` so Vite serves it as a static asset
