/**
 * Astro integration for private links.
 *
 * - Loads PRIVATE_LINK_CODE (and PRIVATE_LINKS_FILE, PRIVATE_LINK_ITERATIONS)
 *   from .env files into process.env for build-time code only. They are not
 *   PUBLIC_ variables and are never read through import.meta.env, so Vite never
 *   inlines them into a bundle.
 * - Gates private static pages in /public (e.g. /interview/ntq/), which bypass
 *   Astro layouts: after the build in dist/, and on the fly on the dev server.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import { gatePage, pageLang } from './html.mjs';

const ENV_KEYS = ['PRIVATE_LINK_CODE', 'PRIVATE_LINKS_FILE', 'PRIVATE_LINK_ITERATIONS'];
const CACHE = Symbol.for('finbert.ngo/private-links-build');
const BUILD_MODULE = '/src/lib/private-links.ts';

function loadPrivateEnv(mode) {
  const env = loadEnv(mode, process.cwd(), ENV_KEYS);
  for (const key of ENV_KEYS) {
    if (process.env[key] === undefined && env[key] !== undefined) process.env[key] = env[key];
  }
}

/** Dev server: serve /public pages that are private with the gate injected. */
function devGate() {
  return {
    name: 'private-links-dev-gate',
    /** @param {import('vite').ViteDevServer} server */
    configureServer(server) {
      const publicDir = join(process.cwd(), 'public');
      const loadBuild = async () => {
        const runner = server.environments?.ssr?.runner;
        const mod = runner ? await runner.import(BUILD_MODULE) : await server.ssrLoadModule(BUILD_MODULE);
        return mod.getPrivateLinksBuild();
      };
      server.middlewares.use(async (req, res, next) => {
        const [rawPath, query = ''] = (req.url ?? '').split('?');
        let path;
        try {
          path = decodeURIComponent(rawPath);
        } catch {
          return next();
        }
        const dir = path.replace(/\/index\.html$/, '/').replace(/^\/+|\/+$/g, '');
        if (!dir || /\.[a-z0-9]+$/i.test(dir) || !existsSync(join(publicDir, dir, 'index.html'))) return next();
        try {
          const build = await loadBuild();
          const page = build.gatedPages.find((p) => p.dir === dir);
          if (!page) return next();
          if (!path.endsWith('/') && !path.endsWith('/index.html')) {
            // Same as CloudFront: folders end with "/" so relative files resolve.
            res.statusCode = 301;
            res.setHeader('Location', `/${dir}/${query ? `?${query}` : ''}`);
            return res.end();
          }
          const source = readFileSync(join(publicDir, dir, 'index.html'), 'utf8');
          const out = gatePage(source, { id: page.id, lang: pageLang(source), data: build.data });
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(out);
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

/** @returns {import('astro').AstroIntegration} */
export default function privateLinks() {
  return {
    name: 'private-links',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        loadPrivateEnv(command === 'dev' ? 'development' : 'production');
        if (command === 'dev') updateConfig({ vite: { plugins: [devGate()] } });
      },
      'astro:build:done': async ({ dir, logger }) => {
        const cached = globalThis[CACHE];
        if (!cached) {
          throw new Error('[private links] no private link data was built; BaseLayout must call getPrivateLinksBuild().');
        }
        const build = await cached.value;
        const distDir = fileURLToPath(dir);
        for (const page of build.gatedPages) {
          const file = join(distDir, page.dir, 'index.html');
          if (!existsSync(file)) throw new Error(`[private links] ${page.dir}/index.html is missing from the build.`);
          const source = readFileSync(file, 'utf8');
          writeFileSync(file, gatePage(source, { id: page.id, lang: pageLang(source), data: build.data }));
        }
        logger.info(`gated ${build.gatedPages.length} private page(s) in /public.`);
      },
    },
  };
}
