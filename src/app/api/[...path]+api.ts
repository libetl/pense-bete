/**
 * EAS Hosting mirror only: relays /api/* to the Netlify API so the browser stays on a single origin
 * (no CORS, session cookies are set on the mirror's own domain). Only bundled with "server" web output
 * (see app.config.ts); on Netlify, /api/* is routed to the function before reaching the app.
 */
const UPSTREAM = process.env.PENSE_BETE_API_ORIGIN ?? 'https://pense-bete-foyer.netlify.app';

async function proxy(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!url.pathname.startsWith('/api/')) return new Response('Not Found', { status: 404 });
  // The upstream host is fixed: only the path and query of the request are carried over
  const target = new URL(UPSTREAM);
  target.pathname = url.pathname;
  target.search = url.search;

  const headers = new Headers(req.headers);
  headers.delete('host');
  // The API only accepts writes from its own origin: vouch for requests made by this mirror's pages,
  // and forward any other Origin untouched so cross-site requests are still refused upstream.
  if (headers.get('origin') === url.origin) headers.set('origin', UPSTREAM);

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const res = await fetch(target, {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: 'manual',
  });

  // fetch already decoded the body: drop the upstream encoding and length so they aren't applied twice
  const out = new Headers(res.headers);
  out.delete('content-encoding');
  out.delete('content-length');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export { proxy as DELETE, proxy as GET, proxy as PATCH, proxy as POST, proxy as PUT };
