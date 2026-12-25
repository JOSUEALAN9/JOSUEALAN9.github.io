# Fiscontable — la web
Website for cpcs







## Publicación

- `main` es producción (fiscontable.app) y `pruebas` es el sitio de pruebas. Cloudflare publica cada rama sola al
  recibir un commit.
- **Los commits de la web nunca llevan `[skip ci]`** (ni `[ci skip]` o `[cf-pages-skip]`): Cloudflare se salta la
  publicación y producción se queda con la versión anterior. Esa marca solo va en el servidor (Backend-Fiscal), para que
  no se compile el Agente.

## Publicar en pruebas

La web de pruebas la publica Cloudflare Pages con cada push a la rama `pruebas`. El commit de cabeza **no lleva `[skip ci]`**: con esas
palabras Cloudflare lo omite y la página se queda en la versión anterior sin avisar (pasó del 14 al 25 de diciembre de 2026). Después
del push, la revisión «Cloudflare Pages» del commit debe decir `success`.
