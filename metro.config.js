// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');
const http = require('http');

const config = getDefaultConfig(__dirname);

/**
 * Dev-only proxy: requests to `<metro>/mock-api/*` are forwarded to the mock API
 * on localhost:4000. With `expo start --tunnel` the phone can only reach Metro
 * (e.g. on guest Wi-Fi with client isolation), so the API rides the same tunnel.
 */
const MOCK_API_PREFIX = '/mock-api';
const MOCK_API_PORT = Number(process.env.MOCK_API_PORT ?? 4000);

const originalEnhance = config.server?.enhanceMiddleware;
config.server = {
  ...config.server,
  enhanceMiddleware: (metroMiddleware, server) => {
    const next = originalEnhance ? originalEnhance(metroMiddleware, server) : metroMiddleware;
    return (req, res, fallthrough) => {
      if (!req.url?.startsWith(MOCK_API_PREFIX)) return next(req, res, fallthrough);
      const upstream = http.request(
        {
          host: '127.0.0.1',
          port: MOCK_API_PORT,
          method: req.method,
          path: req.url.slice(MOCK_API_PREFIX.length) || '/',
          headers: { ...req.headers, host: `localhost:${MOCK_API_PORT}` },
        },
        (upRes) => {
          res.writeHead(upRes.statusCode ?? 502, upRes.headers);
          upRes.pipe(res);
        },
      );
      upstream.on('error', () => {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'mock_api_unreachable', message: 'Run `npm run server`.' }));
      });
      req.pipe(upstream);
    };
  },
};

module.exports = config;
