// Descarga los binarios yt-dlp y ffmpeg dentro de ./bin (sin brew ni admin)
import { mkdir, chmod, rename, rm } from 'node:fs/promises';
import { existsSync, createWriteStream } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.join(__dirname, '..', 'bin');

const platform = os.platform();
const arch = os.arch();

function ytDlpAsset() {
  if (platform === 'darwin') return 'yt-dlp_macos';
  if (platform === 'win32') return 'yt-dlp.exe';
  return 'yt-dlp_linux';
}

async function download(url, dest, redirects = 0) {
  const https = await import('node:https');
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'multi-downloader-setup' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        if (redirects > 8) return reject(new Error('Demasiados redirects'));
        res.resume();
        return resolve(download(res.headers.location, dest, redirects + 1));
      }
      if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode} en ${url}`));
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let done = 0, lastPct = -1;
      const file = createWriteStream(dest);
      res.on('data', (c) => {
        done += c.length;
        if (total) {
          const pct = Math.floor((done / total) * 100);
          if (pct !== lastPct && pct % 10 === 0) { process.stdout.write(`  ${pct}%\r`); lastPct = pct; }
        }
      });
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve()));
      file.on('error', reject);
    }).on('error', reject);
  });
}

function unzip(zipPath, destDir) {
  return new Promise((resolve, reject) => {
    const p = spawn('unzip', ['-o', zipPath, '-d', destDir], { stdio: 'inherit' });
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error('unzip fallo'))));
    p.on('error', reject);
  });
}

async function main() {
  await mkdir(BIN, { recursive: true });

  // 1) yt-dlp
  const ytPath = path.join(BIN, platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  if (!existsSync(ytPath)) {
    console.log('Descargando yt-dlp…');
    const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ytDlpAsset()}`;
    await download(url, ytPath);
    if (platform !== 'win32') await chmod(ytPath, 0o755);
    console.log('  yt-dlp listo ✓');
  } else {
    console.log('yt-dlp ya existe ✓');
  }

  // 2) ffmpeg (necesario para fusionar video+audio y convertir a mp3)
  const ffPath = path.join(BIN, platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (!existsSync(ffPath)) {
    try {
      if (platform === 'darwin') {
        console.log('Descargando ffmpeg (macOS)…');
        const zip = path.join(BIN, 'ffmpeg.zip');
        await download('https://evermeet.cx/ffmpeg/getrelease/zip', zip);
        await unzip(zip, BIN);
        await rm(zip);
        await chmod(ffPath, 0o755);
        console.log('  ffmpeg listo ✓');
      } else if (platform === 'linux') {
        console.log('ffmpeg: instalalo con tu gestor de paquetes (ej: sudo apt install ffmpeg).');
      } else {
        console.log('ffmpeg: descarga el binario desde https://ffmpeg.org y ponlo en ./bin');
      }
    } catch (e) {
      console.log('  No se pudo bajar ffmpeg automaticamente:', e.message);
      console.log('  Instalalo manualmente y colocalo en ./bin (o en el PATH).');
    }
  } else {
    console.log('ffmpeg ya existe ✓');
  }

  console.log('\nListo. Arranca con:  npm start\n');
}

main().catch((e) => { console.error('Error en setup:', e); process.exit(1); });
