// Multi Downloader - logica del cliente

const $ = (id) => document.getElementById(id);
const form = $('searchForm');
const urlInput = $('urlInput');
const searchBtn = $('searchBtn');
const statusEl = $('status');
const resultEl = $('result');
const downloadsEl = $('downloads');

let current = null; // info del video actual

function setStatus(msg, kind = '') {
  // kind: '' | 'loading' | 'error'
  if (!msg) { statusEl.hidden = true; return; }
  statusEl.hidden = false;
  statusEl.textContent = msg;
  statusEl.classList.toggle('error', kind === 'error');
  statusEl.classList.toggle('loading', kind === 'loading');
}

function fmtDuration(s) {
  if (!s) return '';
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

function fmtSize(bytes) {
  if (!bytes) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0, n = bytes;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
}

// ---- Buscar info ----
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = urlInput.value.trim();
  if (!url) return;
  resultEl.hidden = true;
  searchBtn.disabled = true;
  setStatus('Analizando enlace', 'loading');
  try {
    const res = await fetch('/api/info?url=' + encodeURIComponent(url));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Error desconocido');
    current = { ...data, url };
    renderResult(data);
    setStatus('');
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    searchBtn.disabled = false;
  }
});

function renderResult(data) {
  $('thumb').src = data.thumbnail || '/icons/icon.svg';
  $('thumb').onerror = () => ($('thumb').src = '/icons/icon.svg');
  $('duration').textContent = fmtDuration(data.duration);
  $('title').textContent = data.title || 'Sin titulo';
  $('uploader').textContent = data.uploader || '';
  $('source').textContent = data.extractor || 'web';

  // Lista de formatos detallada
  const list = $('formatList');
  list.innerHTML = '';
  const seen = new Set();
  const formats = (data.formats || [])
    .slice()
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.abr || 0) - (a.abr || 0));
  for (const f of formats) {
    const key = `${f.height}-${f.ext}-${f.hasAudio}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const li = document.createElement('li');
    li.className = 'format-row';
    const label = f.hasVideo
      ? `${f.height ? f.height + 'p' : f.resolution}${f.fps && f.fps > 30 ? f.fps : ''} · ${f.ext.toUpperCase()}`
      : `Audio ${f.abr ? Math.round(f.abr) + 'kbps' : ''} · ${f.ext.toUpperCase()}`;
    li.innerHTML = `
      <div class="fmt-info">
        <div class="fmt-title">${label}
          ${f.hasVideo ? '<span class="tag v">video</span>' : ''}
          ${f.hasAudio ? '<span class="tag a">audio</span>' : ''}
        </div>
        <div class="fmt-sub">${f.note || ''} ${fmtSize(f.filesize)}</div>
      </div>
      <button>Bajar</button>`;
    li.querySelector('button').addEventListener('click', () =>
      startDownload({ mode: 'format', format_id: f.format_id, label })
    );
    list.appendChild(li);
  }
  resultEl.hidden = false;
}

// ---- Tabs ----
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    $('tab-quick').hidden = tab.dataset.tab !== 'quick';
    $('tab-formats').hidden = tab.dataset.tab !== 'formats';
  });
});

// ---- Botones rapidos ----
document.querySelectorAll('.opt').forEach((btn) => {
  btn.addEventListener('click', () => {
    startDownload({
      mode: btn.dataset.mode,
      quality: btn.dataset.quality,
      label: btn.querySelector('strong').textContent,
    });
  });
});

// ---- Descargar (navegacion directa = el navegador guarda el archivo) ----
function startDownload({ mode, quality, format_id, label }) {
  if (!current) return;
  const params = new URLSearchParams({
    url: current.url,
    mode,
    title: current.title || 'descarga',
  });
  if (quality) params.set('quality', quality);
  if (format_id) params.set('format_id', format_id);

  const item = addDownloadItem(`${current.title} — ${label}`);

  // Usamos un iframe oculto para no perder la pagina y permitir varias descargas
  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.src = '/api/download?' + params.toString();
  document.body.appendChild(iframe);

  // No tenemos progreso real del lado servidor por streaming directo;
  // marcamos como "en proceso" y luego completado de forma optimista.
  iframe.onload = () => finishItem(item, true);
  // Respaldo: el evento load puede no dispararse en descargas; marca tras un tiempo.
  setTimeout(() => finishItem(item, true), 1500 + (quality ? 0 : 0));
  setTimeout(() => iframe.remove(), 120000);
}

function addDownloadItem(name) {
  const el = document.createElement('div');
  el.className = 'dl-item';
  el.innerHTML = `
    <div class="spinner"></div>
    <span class="check">✓</span>
    <span class="dl-name">${name}</span>
    <span class="dl-state">Preparando…</span>`;
  downloadsEl.prepend(el);
  return el;
}

function finishItem(el, ok) {
  if (el.classList.contains('done')) return;
  el.classList.add(ok ? 'done' : 'error');
  el.querySelector('.dl-state').textContent = ok ? 'Iniciada ⬇' : 'Error';
}

// ---- Compartir destino (Web Share Target) ----
const params = new URLSearchParams(location.search);
const shared = params.get('url') || params.get('text');
if (shared) {
  const match = shared.match(/https?:\/\/\S+/);
  if (match) { urlInput.value = match[0]; form.requestSubmit(); }
}

// ---- Pegar desde portapapeles al enfocar vacio ----
urlInput.addEventListener('focus', async () => {
  if (urlInput.value || !navigator.clipboard?.readText) return;
  try {
    const txt = await navigator.clipboard.readText();
    if (/^https?:\/\//.test(txt.trim())) urlInput.value = txt.trim();
  } catch { /* permiso denegado, ignorar */ }
});

// ---- PWA: service worker + instalar ----
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

let deferredPrompt = null;
const installBtn = $('installBtn');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false;
});
installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
  // marcar visualmente como instalada
  document.body.classList.add('pwa-installed');
});

// Detectar si la PWA ya está instalada y aplicar clase al body
function setPWAInstalled(installed) {
  document.body.classList.toggle('pwa-installed', !!installed);
  if (installBtn) installBtn.hidden = !!installed;
}

function detectPWA() {
  const isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
  setPWAInstalled(isStandalone);
}

window.addEventListener('appinstalled', () => setPWAInstalled(true));
if (window.matchMedia) {
  try { window.matchMedia('(display-mode: standalone)').addEventListener('change', (e) => setPWAInstalled(e.matches)); } catch (e) { /* older browsers */ }
}
// Ejecutar detección temprano
detectPWA();
