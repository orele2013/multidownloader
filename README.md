# Multi Downloader 📥

PWA (web app instalable) para descargar **videos y audio** de YouTube, TikTok, Instagram, Facebook, X/Twitter, Twitch y cientos de sitios mas. Usa [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) en el backend y un frontend ligero e instalable como app.

## Características

- 🎬 Descarga video en MP4 (1080p / 720p / 480p) o el formato exacto que elijas
- 🎵 Extrae solo audio en MP3
- 📱 PWA instalable (móvil y escritorio), funciona como app nativa
- 🔗 Pega el enlace o compártelo desde otra app (Share Target)
- 📋 Pega automáticamente desde el portapapeles
- 🌙 Interfaz oscura y responsive
- ⚙️ Servidor Node sin dependencias npm (solo el runtime)

## Instalación

Requisitos: **Node.js 18+**.

```bash
# 1. Descargar yt-dlp y ffmpeg dentro de ./bin (no necesita brew ni admin)
npm run setup

# 2. Arrancar el servidor
npm start
```

Abre **http://localhost:8080** en el navegador.

> En el móvil: entra desde el navegador y usa "Añadir a pantalla de inicio" para instalarla como app.

## Uso

1. Pega el enlace del video.
2. Pulsa **Buscar**.
3. Elige calidad rápida (1080p/720p/480p/MP3) o ve a la pestaña **Formatos** para opciones exactas.
4. El archivo se descarga directo a tu dispositivo.

## Configuración

Variables de entorno opcionales:

| Variable       | Descripción                              | Por defecto       |
|----------------|------------------------------------------|-------------------|
| `PORT`         | Puerto del servidor                      | `8080`            |
| `YT_DLP_PATH`  | Ruta a un yt-dlp ya instalado            | `./bin/yt-dlp`    |
| `FFMPEG_PATH`  | Ruta a un ffmpeg ya instalado            | `./bin/ffmpeg`    |

## Estructura

```
server.js              Servidor HTTP + API (info / download)
scripts/setup.js       Descarga yt-dlp y ffmpeg
public/                Frontend PWA (HTML/CSS/JS, manifest, service worker)
bin/                   Binarios yt-dlp y ffmpeg (generados por setup)
```

## ⚠️ Aviso legal

Esta herramienta es para descargar **contenido propio, con licencia libre o con permiso del autor**. Descargar material protegido sin autorización puede violar los Términos de Servicio de cada plataforma y las leyes de derechos de autor. El uso es responsabilidad de quien la utiliza.
