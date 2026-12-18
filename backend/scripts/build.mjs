// Bundles each Lambda handler into dist/<name>/index.mjs (one zip-able folder per function).
// infra/template.yaml points CodeUri at these folders.
import { build } from 'esbuild';
import { readdirSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
const handlers = readdirSync('src/handlers').filter((f) => f.endsWith('.ts')).map((f) => f.replace(/\.ts$/, ''));

await Promise.all(
  handlers.map((name) =>
    build({
      entryPoints: [`src/handlers/${name}.ts`],
      outfile: `dist/${name}/index.mjs`,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'esm',
      minify: true,
      sourcemap: 'linked',
      // Bundle ALL dependencies (DECISIONS D-018): the Bedrock SDK needs specific @aws-sdk/@smithy
      // versions, so we do not rely on the SDK copy that ships with the Lambda runtime.
      banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
      logLevel: 'warning',
    }),
  ),
);
console.log(`Built ${handlers.length} Lambda bundles: ${handlers.join(', ')}`);
