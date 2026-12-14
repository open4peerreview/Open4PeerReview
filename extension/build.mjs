import { build } from 'esbuild';
import { copyFileSync, mkdirSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(__dirname, 'src');
const OUT = resolve(__dirname, 'dist');

if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

// Three environments, selected by OERHUB_ENV. Unset/unrecognized falls back to
// production — this is what `npm run package:ext`, ci.yml, and release.yml all
// run with no env var set, so that path is intentionally unchanged.
const ENV_CONFIGS = {
  dev: {
    label: 'DEV',
    oerhubUrl: 'http://localhost:3000',
    supabaseUrl: 'http://127.0.0.1:54321',
    // Supabase's well-known local-dev anon key — identical on every local
    // Supabase stack everywhere, not a real secret.
    supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0',
  },
  staging: {
    label: 'STAGING',
    oerhubUrl: 'https://open4-peer-review-git-main-open4-peer-review.vercel.app',
    supabaseUrl: 'https://nkcyjfuzmmkuavhmqyvu.supabase.co',
    supabaseAnonKey: 'sb_publishable_6vhJOVe2yyIdT3C5WpkVrA_4RPF88Hm',
  },
  production: {
    label: 'PRODUCTION',
    oerhubUrl: 'https://open4-peer-review.vercel.app',
    supabaseUrl: 'https://cuxvrofvvpdjlbyyljlq.supabase.co',
    supabaseAnonKey: 'sb_publishable_IQ2JbDHWmWvuXuS5iNueBw_5JzhSmQH',
  },
};

const mode = ENV_CONFIGS[process.env.OERHUB_ENV] ? process.env.OERHUB_ENV : 'production';
const { label, oerhubUrl: OERHUB_URL, supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY } = ENV_CONFIGS[mode];

const base = {
  bundle: true,
  platform: 'browser',
  target: 'chrome120',
  minify: false,
  sourcemap: true,
};

console.log(`  Building extension for ${label} — OERHUB_URL=${OERHUB_URL}, SUPABASE_URL=${SUPABASE_URL}`);

await Promise.all([
  build({
    ...base,
    // background.ts talks to Supabase directly and uses OERHUB_URL as the
    // cookie-read fallback origin — see extension/src/background.ts.
    define: {
      __SUPABASE_URL__: JSON.stringify(SUPABASE_URL),
      __SUPABASE_ANON_KEY__: JSON.stringify(SUPABASE_ANON_KEY),
      __OERHUB_URL__: JSON.stringify(OERHUB_URL),
    },
    entryPoints: [resolve(SRC, 'background.ts')],
    outfile: resolve(OUT, 'background.js'),
    format: 'esm',
  }),
  build({
    ...base,
    loader: { '.woff2': 'dataurl' },
    define: { __OERHUB_URL__: JSON.stringify(OERHUB_URL) },
    entryPoints: [resolve(SRC, 'content.ts')],
    outfile: resolve(OUT, 'content.js'),
    format: 'iife',
  }),
  build({
    ...base,
    loader: { '.woff2': 'dataurl' },
    entryPoints: [resolve(SRC, 'popup.ts')],
    outfile: resolve(OUT, 'popup.js'),
    format: 'iife',
  }),
  build({
    ...base,
    entryPoints: [resolve(SRC, 'dashboard.ts')],
    outfile: resolve(OUT, 'dashboard.js'),
    format: 'iife',
  }),
]);

copyFileSync(resolve(__dirname, 'manifest.json'), resolve(OUT, 'manifest.json'));
copyFileSync(resolve(SRC, 'popup.html'), resolve(OUT, 'popup.html'));

console.log('✓ Extension built → extension/dist/');
console.log('  Load extension/dist/ as an unpacked extension in Chrome.');
