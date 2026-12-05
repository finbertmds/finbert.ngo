// @ts-check
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';
import privateLinks from './src/private-links/integration.mjs';

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));

/**
 * Dev server only: serve public/<folder>/index.html for "/<folder>/", the way
 * CloudFront does in production (infra/finbert-ngo/routing.js.tftpl), so
 * in-project apps such as /interview/ntq/ open with `npm run dev`.
 */
const publicFolderIndex = {
  name: 'public-folder-index',
  /** @param {import('vite').ViteDevServer} server */
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const [path, query = ''] = (req.url ?? '').split('?');
      if (path.endsWith('/') && path !== '/') {
        const file = `${publicDir}${decodeURIComponent(path).slice(1)}index.html`;
        if (existsSync(file)) req.url = `${path}index.html${query ? `?${query}` : ''}`;
      }
      next();
    });
  },
};

export default defineConfig({
  site: 'https://finbert.ngo',
  output: 'static',
  build: {
    // Hashed CSS/JS/fonts land in /assets next to /assets/mascot, so the whole
    // site is index.html + assets/* + a few root icons.
    assets: 'assets',
  },
  // Encrypts private links and gates private pages in /public (see README, "Link private").
  integrations: [privateLinks()],
  vite: {
    plugins: [publicFolderIndex],
  },
});
