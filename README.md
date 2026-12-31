# Fiscontable — la web
Website for cpcs







## Publicación

- `main` es producción (fiscontable.app) y `pruebas` es el sitio de pruebas. Cloudflare publica cada rama sola al
  recibir un commit.
- **Los commits de la web nunca llevan `[skip ci]`** (ni `[ci skip]` o `[cf-pages-skip]`): Cloudflare se salta la
  publicación y producción se queda con la versión anterior. Esa marca solo va en el servidor (Backend-Fiscal), para que
  no se compile el Agente.
- Después de cada push a `pruebas`, la revisión «Cloudflare Pages» de ese commit debe decir `success` (del 14 al 25 de diciembre de
  2026 llevaron `[skip ci]` y el sitio de pruebas se quedó en la versión del 13).
