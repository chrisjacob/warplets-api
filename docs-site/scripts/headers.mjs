// Shared by the loopback build preview and Workers Static Assets.
export const headers = {
  'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; connect-src 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

// Keep HTML, the search index and exports revalidating. Only the hashed
// bundles checked by the manifest get a one-year browser cache lifetime.
export const assetHeaders = [
  '/*',
  ...Object.entries(headers).map(([key,value]) => '  ' + key + ': ' + value),
  '/_astro/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '',
].join('\n');
