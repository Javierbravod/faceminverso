# FaceMinverso

Página web que usa la cámara para detectar tu rostro y hace que un avatar copie tus expresiones en tiempo real (parpadeo, sonrisa, boca abierta, cejas y giro de cabeza). Usa MediaPipe Face Landmarker y todo corre en el navegador: el video no se envía a ningún servidor.

## Archivos

- `index.html`: estructura de la página
- `style.css`: diseño
- `app.js`: cámara, detección facial y dibujo del avatar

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
