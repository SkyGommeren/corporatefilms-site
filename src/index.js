// Serves the site's video files in pieces (byte ranges), which Safari and iPhones need to play them. Everything else is served straight from ./public.
// Update sizes.json (bytes) whenever a video file is replaced.
import sizes from './sizes.json';

export default {
  async fetch(request, env) {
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
