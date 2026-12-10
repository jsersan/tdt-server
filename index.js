// Backend mínimo: caché de los datos de iptv-org, validación de streams y proxy HLS.
import express from 'express';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import dns from 'node:dns/promises';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const PORT = process.env.PORT || 3000;
const TIMEOUT = 10_000;
const DATA = 'https://iptv-org.github.io/api';
const FILES = new Set(['channels', 'streams', 'countries', 'categories', 'logos']);
const DEFAULT_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const app = express();
app.use(compression());
app.set('trust proxy', 1); // detrás del proxy de Render/Arsys, para que el límite use la IP real

// Orígenes del frontend autorizados, separados por comas: ALLOWED_ORIGINS=https://txemaserrano.com
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
  .map(s => { try { return new URL(s).origin; } catch { return s; } }); // tolera barra final o ruta
console.log('Orígenes permitidos:', ORIGINS.length ? ORIGINS.join(', ') : '(ninguno: ALLOWED_ORIGINS sin configurar)');
const warned = new Set();
app.use((req, res, next) => {
  res.vary('Origin'); // siempre: las cachés (CDN/navegador) no deben mezclar respuestas de distintos orígenes
  const o = req.headers.origin;
  if (o && !ORIGINS.includes(o) && !warned.has(o)) {
    warned.add(o);
    console.log(`Origin ${o} sin autorización (ALLOWED_ORIGINS: ${ORIGINS.join(', ') || 'vacía'})`);
  }
  if (o && ORIGINS.length && !ORIGINS.includes(o)) return res.status(403).json({ error: 'Origen no permitido' });
  if (o && ORIGINS.includes(o)) res.set('Access-Control-Allow-Origin', o);
  next();
});
app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

// ---------- Seguridad: el proxy nunca debe llegar a redes internas (SSRF) ----------
const userError = msg => Object.assign(new Error(msg), { user: true });

function isPrivate(ip) {
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  return ip === '::1' || ip === '::' || /^(fc|fd|fe[89ab])/i.test(ip);
}

async function parseTarget(raw) {
  let u;
  try { u = new URL(raw); } catch { throw userError('URL no válida.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw userError('Protocolo no permitido.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addrs.some(a => isPrivate(a.address))) throw userError('Destino no permitido.');
  return u;
}

const str = v => (typeof v === 'string' ? v : '');
const upstreamHeaders = q => ({
  'user-agent': str(q.ua) || DEFAULT_UA,
  accept: '*/*',
  ...(str(q.referrer) ? { referer: str(q.referrer) } : {}),
});

// fetch que valida cada salto de redirección.
async function fetchSafe(raw, headers, signal) {
  let url = str(raw);
  for (let i = 0; i < 5; i++) {
    const u = await parseTarget(url);
    const res = await fetch(u, { headers, signal, redirect: 'manual' });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      await res.body?.cancel();
      url = new URL(next, u).href;
      continue;
    }
    return { res, finalUrl: u.href };
  }
  throw userError('Demasiadas redirecciones.');
}

const isPlaylist = (res, url) => /mpegurl/i.test(res.headers.get('content-type') || '') || /\.m3u8?(\?|$)/i.test(url);

// ---------- Datos de iptv-org (caché 1 h) ----------
const dataCache = new Map();
app.get('/api/iptv/:file', async (req, res) => {
  const f = req.params.file;
  if (!FILES.has(f)) return res.status(404).json({ error: 'No existe' });
  let hit = dataCache.get(f);
  if (!hit || Date.now() - hit.t > 3_600_000) {
    try {
      const r = await fetch(`${DATA}/${f}.json`);
      if (!r.ok) throw new Error(String(r.status));
      hit = { t: Date.now(), body: await r.text() };
      dataCache.set(f, hit);
    } catch {
      if (!hit) return res.status(502).json({ error: 'No se pudo descargar el dato' });
    }
  }
  // Navegador: 5 min. CDN (Vercel): 1 h, y sirve la copia antigua hasta 24 h mientras se renueva en segundo plano.
  // Solo en respuestas correctas: los errores 404/502 no llegan aquí y no se cachean.
  res.set('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  res.type('json').send(hit.body);
});

// ---------- Validación ----------
const checked = new Map();
async function validate(q) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT);
  try {
    const { res, finalUrl } = await fetchSafe(q.url, upstreamHeaders(q), ac.signal);
    if (!res.ok) { await res.body?.cancel(); return { ok: false, reason: `El servidor del stream respondió ${res.status}.` }; }
    if (isPlaylist(res, finalUrl)) {
      const head = (await res.text()).slice(0, 512);
      return head.includes('#EXTM3U') ? { ok: true } : { ok: false, reason: 'La respuesta no es una lista HLS válida.' };
    }
    await res.body?.cancel();
    return { ok: true };
  } catch (e) {
    const reason = e.name === 'AbortError' ? 'El stream tarda demasiado en responder.' : e.user ? e.message : 'No se pudo conectar con el servidor del stream.';
    return { ok: false, reason };
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/validate', async (req, res) => {
  const key = JSON.stringify([req.query.url, req.query.referrer, req.query.ua]);
  const hit = checked.get(key);
  if (hit && Date.now() - hit.t < 60_000) return res.json(hit.v);
  const v = await validate(req.query);
  if (checked.size > 2000) checked.clear();
  checked.set(key, { t: Date.now(), v });
  res.json(v);
});

// ---------- Proxy HLS ----------
function rewritePlaylist(text, base, q) {
  const wrap = ref => {
    const p = new URLSearchParams({ url: new URL(ref, base).href });
    if (str(q.referrer)) p.set('referrer', str(q.referrer));
    if (str(q.ua)) p.set('ua', str(q.ua));
    return `/api/proxy?${p}`;
  };
  return text.split(/\r?\n/).map(line => {
    if (!line.trim()) return line;
    if (line.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${wrap(u)}"`);
    return wrap(line.trim());
  }).join('\n');
}

app.get('/api/proxy', async (req, res) => {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT);
  res.on('close', () => ac.abort());
  try {
    const { res: up, finalUrl } = await fetchSafe(req.query.url, upstreamHeaders(req.query), ac.signal);
    clearTimeout(timer);
    res.status(up.status).set('cache-control', 'no-store');
    if (isPlaylist(up, finalUrl)) {
      res.type('application/vnd.apple.mpegurl').send(rewritePlaylist(await up.text(), finalUrl, req.query));
    } else if (up.body) {
      const type = up.headers.get('content-type');
      if (type) res.type(type);
      Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
    } else {
      res.end();
    }
  } catch (e) {
    clearTimeout(timer);
    if (!res.headersSent) res.status(e.user ? 400 : 502).json({ error: e.user ? e.message : 'No se pudo obtener el stream' });
  }
});

// ---------- Frontend compilado (producción) ----------
const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/dist/client/browser');
if (fs.existsSync(dist)) app.use(express.static(dist));

app.listen(PORT, () => console.log(`Backend en http://localhost:${PORT}`));
