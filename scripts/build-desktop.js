const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

function resolveWithExtension(base) {
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
    path.join(base, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return base;
}

const aliasPlugin = {
  name: 'horizonte-alias',
  setup(build) {
    build.onResolve({ filter: /^@\// }, (args) => {
      const rel = args.path.slice(2);
      const base = path.join(rootDir, rel);
      return { path: resolveWithExtension(base) };
    });
  },
};

const target = process.argv[2] || 'mcp';

async function buildMcp() {
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'mcp/horizonte-mcp/server.ts')],
    outfile: path.join(rootDir, 'dist/mcp/server.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    sourcemap: true,
    plugins: [aliasPlugin],
  });
  console.log('Built dist/mcp/server.js');
}

async function buildDesktop() {
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'desktop/main.ts')],
    outfile: path.join(rootDir, 'dist/desktop/main.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
    plugins: [aliasPlugin],
  });
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'desktop/preload.ts')],
    outfile: path.join(rootDir, 'dist/desktop/preload.js'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: true,
    plugins: [aliasPlugin],
  });
  console.log('Built dist/desktop/main.js and dist/desktop/preload.js');
}

(async () => {
  if (target === 'mcp') await buildMcp();
  else if (target === 'desktop') await buildDesktop();
  else if (target === 'all') {
    await buildMcp();
    await buildDesktop();
  } else {
    throw new Error(`Unknown build target: ${target}`);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
