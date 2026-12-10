export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/v1/web/') ||
        (['GET', 'HEAD'].includes(request.method) && pathname.startsWith('/api/v1/media/'))) return env.BOOKEE_API.fetch(request);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return env.ASSETS.fetch(request);
  },
};
