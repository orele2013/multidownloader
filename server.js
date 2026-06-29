// Multi Downloader - servidor sin dependencias (Node http puro)
// Envuelve yt-dlp para extraer informacion y transmitir descargas.

import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { readFile, stat, mkdtemp, readdir, rm } from 'node:fs/promises';
import { existsSync, createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const BIN_DIR = path.join(__dirname, 'bin');
const PORT = process.env.PORT || 8080;

// Resolver rutas a yt-dlp y ffmpeg (binario local o del sistema)
function resolveBin(name, envVar) {
  if (process.env[envVar] && existsSync(process.env[envVar])) return process.env[envVar];
  const local = path.join(BIN_DIR, name);
  if (existsSync(local)) return local;
  return name; // confiar en el PATH
}
const YT_DLP = resolveBin('yt-dlp', 'YT_DLP_PATH');
const FFMPEG = resolveBin('ffmpeg', 'FFMPEG_PATH');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function sanitizeFilename(name) {
  return (name || 'download').replace(/[^\w\-. ]+/g, '_').slice(0, 120).trim() || 'download';
}

function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(YT_DLP, args, { windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => reject(e));
    child.on('close', (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(err || `yt-dlp salio con codigo ${code}`));
    });
  });
}

// GET /api/info?url=...  -> metadata + formatos
async function handleInfo(req, res, url) {
  const target = url.searchParams.get('url');
  if (!target) return sendJson(res, 400, { error: 'Falta el parametro url' });
  try {
    const raw = await runYtDlp([
      '-J',
      '--no-playlist',
      '--no-warnings',
      target,
    ]);
    const data = JSON.parse(raw);
    const formats = (data.formats || [])
      .filter((f) => f.vcodec !== 'none' || f.acodec !== 'none')
      .map((f) => ({
        format_id: f.format_id,
        ext: f.ext,
        resolution: f.resolution || (f.height ? `${f.width || ''}x${f.height}` : 'audio'),
        height: f.height || 0,
        fps: f.fps || null,
        filesize: f.filesize || f.filesize_approx || null,
        vcodec: f.vcodec,
        acodec: f.acodec,
        abr: f.abr || null,
        note: f.format_note || '',
        hasVideo: f.vcodec && f.vcodec !== 'none',
        hasAudio: f.acodec && f.acodec !== 'none',
      }));
    sendJson(res, 200, {
      title: data.title,
      uploader: data.uploader || data.channel || data.uploader_id || '',
      duration: data.duration || null,
      thumbnail: data.thumbnail || (data.thumbnails?.slice(-1)[0]?.url) || null,
      extractor: data.extractor_key || data.extractor || '',
      webpage_url: data.webpage_url || target,
      formats,
    });
  } catch (e) {
    sendJson(res, 500, { error: 'No se pudo obtener la informacion. ' + cleanErr(e.message) });
  }
}

// GET /api/download?url=...&mode=video|audio|format&format_id=...&quality=...
// Descarga a un archivo temporal (necesario para convertir a mp3 y fusionar mp4,
// que requieren un destino con seek) y luego lo transmite al cliente.
async function handleDownload(req, res, url) {
  const target = url.searchParams.get('url');
  const mode = url.searchParams.get('mode') || 'video';
  const formatId = url.searchParams.get('format_id');
  const quality = url.searchParams.get('quality') || 'best';
  const title = sanitizeFilename(url.searchParams.get('title'));
  if (!target) return sendJson(res, 400, { error: 'Falta el parametro url' });

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'mdl-'));
  const outTmpl = path.join(tmpDir, 'media.%(ext)s');
  const args = [
    '--no-playlist', '--no-warnings', '--no-part',
    '-o', outTmpl,
  ];
  // Solo pasar --ffmpeg-location si apunta a un binario real; con el nombre
  // pelado yt-dlp lo trata como ruta literal y no encuentra ffmpeg/ffprobe.
  if (FFMPEG !== 'ffmpeg') args.push('--ffmpeg-location', FFMPEG);

  if (mode === 'audio') {
    args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
  } else if (mode === 'format' && formatId) {
    // Formato exacto elegido; agregamos el mejor audio si el formato es solo video
    args.push('-f', `${formatId}+bestaudio/${formatId}`, '--merge-output-format', 'mp4');
  } else {
    const h = parseInt(quality, 10);
    const sel = Number.isFinite(h)
      ? `bestvideo[height<=${h}]+bestaudio/best[height<=${h}]/best`
      : 'bestvideo+bestaudio/best';
    args.push('-f', sel, '--merge-output-format', 'mp4');
  }
  args.push(target);

  const cleanup = () => rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  const child = spawn(YT_DLP, args, { windowsHide: true });
  let errBuf = '';
  let aborted = false;
  child.stderr.on('data', (d) => (errBuf += d));
  req.on('close', () => { if (!res.writableEnded) { aborted = true; child.kill('SIGKILL'); } });

  child.on('error', (e) => {
    if (!res.headersSent) sendJson(res, 500, { error: e.message });
    cleanup();
  });

  child.on('close', async (code) => {
    if (aborted) return cleanup();
    if (code !== 0) {
      if (!res.headersSent) sendJson(res, 500, { error: cleanErr(errBuf) || 'La descarga fallo' });
      return cleanup();
    }
    try {
      const files = (await readdir(tmpDir)).filter((f) => f.startsWith('media.'));
      if (!files.length) throw new Error('No se genero ningun archivo');
      const filePath = path.join(tmpDir, files[0]);
      const ext = path.extname(files[0]).slice(1) || (mode === 'audio' ? 'mp3' : 'mp4');
      const info = await stat(filePath);
      res.writeHead(200, {
        'Content-Type': ext === 'mp3' ? 'audio/mpeg' : ext === 'mp4' ? 'video/mp4' : 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${title}.${ext}"`,
        'Content-Length': info.size,
        'Cache-Control': 'no-store',
      });
      const stream = createReadStream(filePath);
      stream.pipe(res);
      stream.on('close', cleanup);
      stream.on('error', cleanup);
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, { error: e.message });
      cleanup();
    }
  });
}

function cleanErr(msg = '') {
  return msg.split('\n').filter(Boolean).slice(-2).join(' ').replace(/ERROR:\s*/g, '').slice(0, 300);
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

async function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(PUBLIC_DIR)) return sendJson(res, 403, { error: 'Prohibido' });
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('no file');
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h1>404</h1>');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;
  try {
    if (pathname === '/api/info') return await handleInfo(req, res, url);
    if (pathname === '/api/download') return handleDownload(req, res, url);
    if (pathname === '/api/health') return sendJson(res, 200, { ok: true, ytdlp: YT_DLP, ffmpeg: FFMPEG });
    return await serveStatic(req, res, pathname);
  } catch (e) {
    sendJson(res, 500, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  Multi Downloader corriendo en  http://localhost:${PORT}`);
  console.log(`  yt-dlp: ${YT_DLP}`);
  console.log(`  ffmpeg: ${FFMPEG}\n`);
});
