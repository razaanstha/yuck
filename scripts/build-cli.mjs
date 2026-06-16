import { chmod, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

await build({
  entryPoints: ["bin/yuck.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: "dist/yuck.mjs",
  banner: {
    js: "#!/usr/bin/env node"
  },
  external: ["node:*"],
  logLevel: "info"
});

const bundled = await readFile("dist/yuck.mjs", "utf8");
const withoutSourceShebang = bundled.replace(/^#!\/usr\/bin\/env -S node --import tsx\n#!\/usr\/bin\/env node\n/, "#!/usr/bin/env node\n");
await writeFile("dist/yuck.mjs", withoutSourceShebang);
await chmod("dist/yuck.mjs", 0o755);
