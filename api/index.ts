import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server-app';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const forwardedPath = urlObj.searchParams.get('__path');

  if (forwardedPath !== null) {
    urlObj.searchParams.delete('__path');
    if (
      urlObj.pathname === '/api/index' ||
      urlObj.pathname === '/api' ||
      urlObj.pathname === '/'
    ) {
      const cleanSubpath = forwardedPath.replace(/^\/+/, '');
      urlObj.pathname = cleanSubpath ? `/api/${cleanSubpath}` : '/api';
    }
    req.url = `${urlObj.pathname}${urlObj.search}`;
  }

  return app(
    req as unknown as Parameters<typeof app>[0],
    res as unknown as Parameters<typeof app>[1]
  );
}
