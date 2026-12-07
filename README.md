# AETHERCRAFT

**AETHERCRAFT** is a shader-enhanced 3D voxel sandbox built with **TypeScript**, **Vite**, and **Three.js**.

## Features
- **Custom Shader Pipeline**: Atmospheric sky scattering dome with twinkling stars, Golden Hour / Morning / Dusk / Night presets, `PCFSoftShadowMap` shadows, ACES Filmic tone mapping, and half-resolution `UnrealBloomPass`.
- **Custom GLSL Water**: Multi-octave animated ripples, Fresnel sky reflection, turquoise depth tinting, HDR sun specular glints, and shoreline contact foam.
- **Voxel World & Lighting**: Procedural multi-biome terrain (Meadows, Sakura Groves, Birch Forests, Limestone Highlands, Lagoons, Snow Peaks), cross-chunk trees, 4-corner voxel ambient occlusion with diagonal flip, and emitter-only BFS warm block-light propagation.
- **First-Person Gameplay**: Swept AABB physics, creative flight, sneak edge-guard, water swimming & shoreline exit hop, 3D held block viewmodel with walk bobbing & swing animation, continuous mining/placing, and `localStorage` edit persistence.
- **Glassmorphic UI & Procedural Audio**: 9-slot isometric 3D hotbar, categorized 28-block Creative Palette (`E`), Atmosphere Studio (`Esc`) with Fast / Balanced / Ultra quality presets, Photo Mode (`H`), PNG Screenshot (`P`), and Web Audio procedural sound effects.

## Getting Started

```bash
npm install
npm run dev
```

## Controls
- `WASD` / Arrows: Move (`Ctrl` or double-tap `W` to Sprint, `Shift` / `C` to Sneak or Descend)
- `Space`: Jump / Swim Up (`F` or double-tap `Space` for Creative Flight)
- `Left Click`: Break block (hold to mine continuously)
- `Right Click`: Place block (replaces tall grass/flowers directly)
- `Middle Click` / `Q`: Pick block
- `1–9` / Scroll Wheel: Select hotbar slot
- `E`: Creative Block Palette
- `T`: Cycle Time Preset
- `H`: Photo Mode (hide HUD)
- `P`: Save PNG Screenshot
- `M`: Mute / Unmute Audio
- `R`: Generate New Seed World
- `Esc` / `Tab`: Atmosphere Studio & Settings
