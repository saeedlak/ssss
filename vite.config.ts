import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {transformSync} from 'esbuild';
import fs from 'fs';
import path from 'path';
import {build as viteBuild, defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function assembleStandaloneOfflineHtml(params: {
  html: string;
  cssContents: string[];
  jsContents: string[];
  iconSvgContent: string | null;
  needsIifeTransform?: boolean;
}): string {
  let out = params.html;

  // Strip external stylesheet, preload, and manifest tags that do not work over file://
  out = out.replace(/<link[^>]+rel=["']stylesheet["'][^>]*>\s*/gi, '');
  out = out.replace(/<link[^>]+rel=["']modulepreload["'][^>]*>\s*/gi, '');
  out = out.replace(/<link[^>]+rel=["']manifest["'][^>]*>\s*/gi, '');
  out = out.replace(/<link[^>]+rel=["']apple-touch-icon["'][^>]*>\s*/gi, '');
  out = out.replace(/<script[^>]+type=["']module["'][^>]*src=[^>]*><\/script>\s*/gi, '');
  out = out.replace(/<script[^>]+id=["']vite-plugin-pwa:register-sw["'][^>]*><\/script>\s*/gi, '');

  if (params.iconSvgContent) {
    const encodedSvg = encodeURIComponent(params.iconSvgContent.trim());
    const dataUri = `data:image/svg+xml;charset=utf-8,${encodedSvg}`;
    out = out.replace(
      /<link[^>]+rel=["']icon["'][^>]*>/i,
      () => `<link rel="icon" type="image/svg+xml" href="${dataUri}" />`,
    );
  } else {
    out = out.replace(/<link[^>]+rel=["']icon["'][^>]*>\s*/gi, '');
  }

  const combinedCss = params.cssContents.join('\n');
  if (combinedCss.trim()) {
    const safeCss = combinedCss.replace(/<\/style/gi, () => '<\\/style');
    // Use callback function so $-sequences inside CSS are never interpreted as String.replace patterns
    out = out.replace('</head>', () => `  <style>\n${safeCss}\n  </style>\n  </head>`);
  }

  const combinedJs = params.jsContents
    .map((code) => {
      if (!params.needsIifeTransform) {
        return code;
      }
      try {
        const transformed = transformSync(code, {
          loader: 'js',
          format: 'iife',
          target: 'es2020',
          minify: false,
        });
        return transformed.code;
      } catch {
        return code;
      }
    })
    .join('\n');

  if (combinedJs.trim()) {
    const safeJs = combinedJs.replace(/<\/script/gi, () => '<\\/script');
    // CRITICAL: use callback function so React/minified JS containing $&, $`, $', $$ does not corrupt HTML/JS
    out = out.replace('</body>', () => `  <script>\n${safeJs}\n  </script>\n  </body>`);
  }

  return out;
}

function getLatestOfflineSourceMtime(rootDir: string): number {
  let latest = 0;
  const checkFile = (filePath: string) => {
    try {
      const stat = fs.statSync(filePath);
      if (stat.mtimeMs > latest) latest = stat.mtimeMs;
    } catch {
      // ignore
    }
  };
  const walkDir = (dir: string) => {
    try {
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        if (entry.name === 'node_modules' || entry.name === 'dist') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walkDir(full);
        } else if (entry.isFile()) {
          checkFile(full);
        }
      }
    } catch {
      // ignore
    }
  };
  checkFile(path.join(rootDir, 'index.html'));
  checkFile(path.join(rootDir, 'vite.config.ts'));
  walkDir(path.join(rootDir, 'src'));
  return latest;
}

function windowsOfflineBundlePlugin(): Plugin {
  let cachedDevHtml: string | null = null;
  let cachedDevMtime = 0;
  let buildPromise: Promise<string> | null = null;

  const pwaNoopPlugin: Plugin = {
    name: 'pwa-noop-for-offline-bundle',
    resolveId(id: string) {
      if (id === 'virtual:pwa-register') {
        return '\0virtual:pwa-register-noop';
      }
      return null;
    },
    load(id: string) {
      if (id === '\0virtual:pwa-register-noop') {
        return 'export function registerSW() { return () => Promise.resolve(); }\n';
      }
      return null;
    },
  };

  async function buildOfflineHtmlInMemory(): Promise<string> {
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let result;
    try {
      result = await viteBuild({
        root: __dirname,
        mode: 'production',
        configFile: false,
        logLevel: 'silent',
        define: {
          'process.env.NODE_ENV': '"production"',
        },
        plugins: [react(), tailwindcss(), pwaNoopPlugin],
        resolve: {
          alias: {
            '@': path.resolve(__dirname, '.'),
          },
        },
        build: {
          write: false,
          emptyOutDir: false,
          minify: true,
          assetsInlineLimit: 256 * 1024,
          rollupOptions: {
            output: {
              inlineDynamicImports: true,
              format: 'iife',
            },
          },
        },
      });
    } finally {
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
    }

    const outputs = Array.isArray(result) ? result[0].output : 'output' in result ? result.output : [];
    let rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
    const cssContents: string[] = [];
    const jsContents: string[] = [];

    for (const chunk of outputs) {
      if (chunk.type === 'asset') {
        if (chunk.fileName.endsWith('.html') && typeof chunk.source === 'string') {
          rawHtml = chunk.source;
        } else if (chunk.fileName.endsWith('.css')) {
          cssContents.push(
            typeof chunk.source === 'string'
              ? chunk.source
              : Buffer.from(chunk.source).toString('utf-8'),
          );
        }
      } else if (chunk.type === 'chunk' && chunk.isEntry) {
        jsContents.push(chunk.code);
      }
    }

    const iconPath = path.resolve(__dirname, 'public/icon.svg');
    const iconSvg = fs.existsSync(iconPath) ? fs.readFileSync(iconPath, 'utf-8') : null;

    return assembleStandaloneOfflineHtml({
      html: rawHtml,
      cssContents,
      jsContents,
      iconSvgContent: iconSvg,
      needsIifeTransform: false,
    });
  }

  return {
    name: 'windows-offline-bundle',
    configureServer(server) {
      server.middlewares.use('/windows-offline-app.html', async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        try {
          const forceRefresh = req.url?.includes('refresh=1');
          const latestMtime = getLatestOfflineSourceMtime(__dirname);
          if (forceRefresh || !cachedDevHtml || latestMtime > cachedDevMtime) {
            cachedDevHtml = null;
            if (!buildPromise) {
              buildPromise = buildOfflineHtmlInMemory().finally(() => {
                buildPromise = null;
              });
            }
            cachedDevHtml = await buildPromise;
            cachedDevMtime = latestMtime;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(req.method === 'HEAD' ? undefined : cachedDevHtml);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(err instanceof Error ? err.message : 'Failed to build offline bundle');
        }
      });
    },
    async closeBundle(error?: Error) {
      if (error) return;
      const distDir = path.resolve(__dirname, 'dist');
      if (!fs.existsSync(distDir)) return;
      const standaloneHtml = await buildOfflineHtmlInMemory();
      fs.writeFileSync(path.join(distDir, 'windows-offline-app.html'), standaloneHtml, 'utf-8');
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/sherkat/',
          name: 'شرکت | سامانه جامع حقوق و دستمزد',
          short_name: 'شرکت',
          description:
            'برنامه اجرایی حسابداری حقوق و دستمزد شرکت: کارمندان، کارکرد، احکام استخدامی، وام و فیش حقوقی با قابلیت اجرای آفلاین و مستقل',
          theme_color: '#0f766e',
          background_color: '#f8fafc',
          display: 'standalone',
          dir: 'rtl',
          lang: 'fa',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      windowsOfflineBundlePlugin(),
      // Defer vite-plugin-pwa dev SW HMR notification until WebSocket connects (fixes Vite 8 SendBeforeConnectError)
      {
        name: 'fix-pwa-dev-hmr-send',
        apply: 'serve',
        transform(code: string, id: string) {
          if (id === '\0/@vite-plugin-pwa/pwa-entry-point-loaded') {
            if (process.env.DISABLE_HMR === 'true') {
              return {
                code: 'export default function registerDevSW() {}\n',
                map: null,
              };
            }
            return {
              code: code.replace(
                /import\.meta\.hot\.send\(([^)]+)\);?/g,
                "import.meta.hot?.on('vite:ws:connect', () => { try { import.meta.hot?.send($1); } catch {} });",
              ),
              map: null,
            };
          }
          return null;
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
