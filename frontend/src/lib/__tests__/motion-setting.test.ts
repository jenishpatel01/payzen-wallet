import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { introBootScript, PREFS_KEY } from "@/lib/intro";

const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
const MEDIA = "@media (prefers-reduced-motion: reduce) {";

/** The text between the braces of the block opening at `open` (the index of its `{`). */
function blockBody(source: string, open: number) {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return { body: source.slice(open + 1, i), end: i };
  }
  throw new Error("unbalanced braces");
}

/** Rules in a CSS block body as { selectors, declarations }, comments dropped. */
function rules(body: string) {
  const clean = body.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(",").map((s) => s.trim()).filter(Boolean),
    declarations: m[2].replace(/\s+/g, " ").trim(),
  }));
}

function mediaBlocks() {
  const blocks: { body: string; after: string }[] = [];
  let at = css.indexOf(MEDIA);
  while (at !== -1) {
    const { body, end } = blockBody(css, at + MEDIA.length - 1);
    blocks.push({ body, after: css.slice(end + 1) });
    at = css.indexOf(MEDIA, end);
  }
  return blocks;
}

describe("reduced-motion CSS follows the in-app Motion setting", () => {
  const blocks = mediaBlocks();

  it("has reduced-motion blocks to check", () => {
    expect(blocks.length).toBeGreaterThan(0);
  });

  it('skips the OS flag when Motion is "full"', () => {
    for (const { body } of blocks) {
      for (const rule of rules(body)) {
        for (const selector of rule.selectors) expect(selector).toMatch(/^:root:not\(\[data-motion="full"\]\) /);
      }
    }
  });

  it('repeats every rule for Motion "reduced", whatever the OS says', () => {
    for (const { body, after } of blocks) {
      const twins = rules(after.slice(0, after.indexOf("}") + 1));
      for (const rule of rules(body)) {
        const expected = rule.selectors.map((s) => s.replace(':root:not([data-motion="full"])', ':root[data-motion="reduced"]'));
        expect(twins).toContainEqual({ selectors: expected, declarations: rule.declarations });
      }
    }
  });
});

describe("boot script", () => {
  function boot(prefs: string | null) {
    const html = { dataset: {} as Record<string, string>, classList: { add() {} } };
    const storage = (value: string | null) => ({ getItem: (key: string) => (key === PREFS_KEY ? value : null) });
    new Function("document", "localStorage", "sessionStorage", introBootScript)(
      { documentElement: html },
      storage(prefs),
      storage(null),
    );
    return html.dataset;
  }

  const saved = (motion: string) => JSON.stringify({ state: { motion }, version: 1 });

  it("applies a saved Reduced or Full setting before first paint", () => {
    expect(boot(saved("reduced")).motion).toBe("reduced");
    expect(boot(saved("full")).motion).toBe("full");
  });

  it("leaves System, unknown values and broken storage to the OS", () => {
    expect(boot(saved("system")).motion).toBeUndefined();
    expect(boot(saved("<script>")).motion).toBeUndefined();
    expect(boot("not json").motion).toBeUndefined();
    expect(boot(null).motion).toBeUndefined();
  });

  it("still marks the intro when the preferences are unreadable", () => {
    expect(boot("not json").intro).toBe("play");
  });
});
