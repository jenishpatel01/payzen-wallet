import { describe, expect, it } from "vitest";
import { withScriptNonce } from "@/lib/security/frame-nonce";

describe("withScriptNonce", () => {
  it("gives a bare inline script the page nonce", () => {
    expect(withScriptNonce("<html><script>run()</script></html>", "abc123")).toBe('<html><script nonce="abc123">run()</script></html>');
  });

  it("leaves scripts that already have attributes alone", () => {
    const html = '<script src="/x.js"></script><script nonce="keep">a()</script>';
    expect(withScriptNonce(html, "abc123")).toBe(html);
  });

  it("changes nothing without a nonce, as in development", () => {
    const html = "<script>run()</script>";
    expect(withScriptNonce(html, null)).toBe(html);
    expect(withScriptNonce(html, "")).toBe(html);
  });

  it("refuses a nonce that could break out of the attribute", () => {
    const html = "<script>run()</script>";
    expect(withScriptNonce(html, 'x"><img onerror=alert(1)>')).toBe(html);
  });
});
