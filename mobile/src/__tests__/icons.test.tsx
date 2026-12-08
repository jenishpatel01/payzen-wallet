import fs from "node:fs";
import path from "node:path";

/**
 * @/components/icons imports each Lucide icon from its own file, so Metro doesn't bundle the
 * whole set. Checked against the package's own index, so each name stays the icon it was.
 */
const root = path.join(__dirname, "..", "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(tsx?|jsx?)$/.test(e.name) ? [p] : [];
  });
}

describe("icons", () => {
  const ours = [...read("src/components/icons.ts").matchAll(/export \{ default as (\w+) \} from "lucide-react-native\/icons\/([a-z0-9-]+)";/g)];
  const index = read("node_modules/lucide-react-native/dist/esm/lucide-react-native.mjs");
  const fileOf = new Map<string, string>();
  for (const [, names = "", file = ""] of index.matchAll(/export \{([^}]*)\} from '\.\/icons\/([a-z0-9-]+)\.mjs'/g))
    for (const part of names.split(",")) {
      const name = part.trim().match(/^default as (\w+)$/)?.[1];
      if (name) fileOf.set(name, file);
    }

  it("maps each name to the file the package exports it from", () => {
    expect(ours.length).toBeGreaterThan(0);
    for (const [, name = "", file] of ours) expect([name, file]).toEqual([name, fileOf.get(name)]);
  });

  it("is the only place that imports from lucide-react-native", () => {
    const offenders = sourceFiles("src").filter((f) => /from ["']lucide-react-native["']/.test(read(f)));
    expect(offenders).toEqual([]);
  });
});
