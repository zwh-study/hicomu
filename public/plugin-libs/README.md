# Local Plugin Runtime Libraries (`public/plugin-libs/`)

Place UMD/IIFE browser builds of whitelisted plugin libraries here so HiComu can inline them
directly into sandboxed plugin iframes with zero external CDN requests.

Supported libraries (registered in `lib/community-plugin-shared.ts`):
- `three.min.js` — Three.js UMD/global build exposing `window.THREE` (e.g. `three@0.149.0/build/three.min.js` or a compatible bundle that sets `window.THREE`).

To refresh `three.min.js` from npm/unpkg when online:
```bash
curl -fsSL https://unpkg.com/three@0.149.0/build/three.min.js -o public/plugin-libs/three.min.js
```
