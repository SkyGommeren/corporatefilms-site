// Two jobs: /api/quote emails the booking form to INBOX, and the videos are served in pieces.
// Videos: serves the site's video files in pieces (byte ranges), which Safari and iPhones need to play them. Everything else is served straight from ./public.
// Update sizes.json (bytes) whenever a video file is replaced.
import sizes from './sizes.json';

const INBOX = 'corporatefilmz@gmail.com', SENDER = 'booking@corporatefilms.mov';
const KINDS = ['Music video', 'Reels', 'Concert', 'Short film', 'Commercial'];
const say = (status, ok) => new Response(JSON.stringify({ ok }), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});

async function quote(request, env) {
  if (request.method !== 'POST') return say(405, false);
  // only our own page may use this, and only with a small message
  const origin = request.headers.get('origin');
  if (origin !== new URL(request.url).origin || !(request.headers.get('content-type') || '').startsWith('application/json')) return say(403, false);
  let d;
  try {
    const raw = await request.text();
    if (raw.length > 8000) return say(413, false);
    d = JSON.parse(raw);
  } catch { return say(400, false); }
  if (!d || typeof d !== 'object') return say(400, false);
  // a field people cannot see: only bots fill it in. Tell them it worked and send nothing.
  if (d.website) return say(200, true);
  const line = (k, max) => String(d[k] ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);
  const artist = line('artist', 120), email = line('email', 160), kind = line('kind', 40);
  const idea = String(d.idea ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 1200);
  if (!artist || !KINDS.includes(kind) || !/^[^\s@<>"(),;:\\]+@[^\s@<>"(),;:\\]+\.[^\s@<>"(),;:\\]{2,}$/.test(email)) return say(400, false);
  // a few a minute from one address is plenty
  if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'none' })).success) return say(429, false);
  if (!env.EMAIL) return say(503, false);
  const rows = [['Artist or band', artist], ['Their email', email], ['Song or project', line('song', 120)], ['What to shoot', kind], ['Shoot date', line('when', 60)], ['Track', line('link', 300)]];
  const text = rows.filter(r => r[1]).map(r => `${r[0]}: ${r[1]}`).join('\n') + (idea ? `\n\nThe idea so far:\n${idea}` : '') + '\n\nSent from the booking form on corporatefilms.mov. Reply to this email to answer them.';
  try {
    await env.EMAIL.send({ from: { email: SENDER, name: 'Corporate Films booking' }, to: INBOX, replyTo: email, subject: `Quote request: ${artist}, ${kind}`, text });
    return say(200, true);
  } catch (e) {
    console.error('booking email failed', e && e.code);
    return say(502, false);
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === '/api/quote') return quote(request, env);
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
    const file = await env.ASSETS.fetch(new Request(request.url, { method: request.method }));
    const headers = new Headers(file.headers);
    headers.set('Accept-Ranges', 'bytes');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Strict-Transport-Security', 'max-age=31536000');
    if (file.ok) headers.set('Cache-Control', 'public, max-age=86400');
    const size = Number(file.headers.get('content-length')) || sizes[new URL(request.url).pathname];
    if (file.ok && size) headers.set('Content-Length', String(size));
    if (!file.ok || !range || !size || (!range[1] && !range[2]) || request.method !== 'GET')
      return new Response(file.body, { status: file.status, headers });
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      await file.body?.cancel();
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
    headers.set('Content-Length', String(end - start + 1));
    if (start === 0 && end === size - 1) return new Response(file.body, { status: 206, headers });
    const { readable, writable } = new FixedLengthStream(end - start + 1);
    (async () => {
      const reader = file.body.getReader(), writer = writable.getWriter();
      let at = 0;
      try {
        while (at <= end) {
          const { done, value } = await reader.read();
          if (done) break;
          const a = Math.max(0, start - at), b = Math.min(value.length, end + 1 - at);
          if (b > a) await writer.write(value.subarray(a, b));
          at += value.length;
        }
        await writer.close();
        await reader.cancel();
      } catch { reader.cancel().catch(() => {}); }
    })();
    return new Response(readable, { status: 206, headers });
  },
};
