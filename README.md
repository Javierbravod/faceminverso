# FaceMinverso

Página web que usa la cámara para detectar tu rostro y hace que una cabeza 3D copie tus expresiones en tiempo real (52 gestos: parpadeo, sonrisa, boca, cejas, mirada y giro de cabeza). Usa MediaPipe Face Landmarker para la detección y three.js para el 3D. Todo corre en el navegador: el video no se envía a ningún servidor.

## Archivos

- `index.html`: estructura de la página
- `style.css`: diseño
- `app.js`: cámara, detección facial y animación de la cabeza 3D
- `vrm-avatars.js`: 6 avatares VRM (conejo, robot, astronauta, alien, rana, osito) de la colección [100Avatars](https://opensourceavatars.com) de Polygonal Mind, licencia CC0. Se cargan desde Arweave.
- `yorkie.js`: avatar de yorkshire hecho con formas de three.js (parpadea, abre la boca, mueve orejas y cola)
- `models/avatar.glb`: avatar realista creado en Avaturn (copia el giro de cabeza)
- `models/facecap.glb`: cabeza 3D con 52 gestos ARKit, modelo [Face Cap](https://www.bannaflak.com/face-cap) tomado de los ejemplos de three.js

## Probarla en tu computador

La cámara solo funciona en `https://` o en `localhost`, así que no basta con hacer doble clic en `index.html`. Desde esta carpeta:

```
npx serve .
```

Y abre http://localhost:3000.

## Publicarla en Vercel conectada a GitHub

1. En https://github.com/new crea un repositorio llamado `faceminverso`.
2. Sube estos archivos (botón "uploading an existing file", o con git):
   ```
   git init
   git add .
   git commit -m "Primera versión de FaceMinverso"
   git branch -M main
   git remote add origin https://github.com/<tu-usuario>/faceminverso.git
   git push -u origin main
   ```
3. En https://vercel.com/new elige "Import Git Repository" y selecciona `faceminverso`.
4. Framework Preset: **Other**. No hace falta comando de build. Presiona **Deploy**.
5. Quedará en `https://faceminverso.vercel.app` (si el nombre está libre). Cada `git push` a `main` vuelve a publicar la página sola.
