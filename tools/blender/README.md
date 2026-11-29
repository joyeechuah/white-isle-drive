# Experimental Blender GLB Vehicle Prototype

Scripts that deterministically generate an experimental vehicle model in Blender 5.3 and export it as a plain glTF Binary (`.glb`) under `assets/models/`.

The model is **opt-in and disabled by default** behind `?models=glb`. Without that query flag, neither `vendor/GLTFLoader.js` nor `assets/models/hero-coupe-1.glb` is ever requested.

## Hero GT Coupé (`hero-coupe-1.glb`)

`hero_coupe.py` generates an original Mediterranean grand-tourer sports coupé matching the `gt` car class footprint (`PROF.gt`: wheelbase `2.80 m`, half-width `0.95 m`, wheel radius `0.36 m`, Y-up, nose toward `+Z`, road at `y = 0`).

### Reproduce (Blender 5.3)

```sh
blender --background --factory-startup --python tools/blender/hero_coupe.py -- \
  --out assets/models/hero-coupe-1.glb --stats tools/blender/hero-coupe-1.stats.json
```

Repeated runs produce identical bytes (verified SHA-256 `5578a6c3992b8b896074f53f88347181a29e51fffa0ae2e2a224d2d04ddfc583`).

### Budgets & Constraints

| Metric | Budget | Measured (`hero-coupe-1.glb`) |
| --- | --- | --- |
| File size (plain GLB, no Draco/WASM) | `<= 200 KB` | `70,052 B` (`68.4 KB`) |
| Triangle count | `<= 5,000` | `1,248` |
| Meshes / draw calls | `<= 3` | `3` (`BodyPaint`, `TrimDetails`, `Glass`) |
| Dynamic paint & wheels | Preserved | `BodyPaint` dynamically tinted via `c.paint(hex)`; procedural animated wheels & brake calipers retained |
| CSP & SRI | Strict | Vendored three.js r128 `vendor/GLTFLoader.js` verified via SHA-512 SRI; textures decoded via `THREE.TextureLoader` (`<img>`) to comply with strict `connect-src` |
| Shader warm-up | Zero runtime compile stutter | Matching stand-in materials compiled inside `warmUp()` when `?models=glb` is active |
