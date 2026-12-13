/**
 * A sandboxed `srcDoc` iframe inherits the page's Content-Security-Policy, whose `script-src` only
 * allows scripts that carry the per-request nonce. Scene documents we embed ship a bare inline
 * `<script>`, so without the nonce the browser refuses to run it and the scene stays blank.
 * Giving that tag the page's own nonce keeps the policy exactly as strict as it is.
 */
export function withScriptNonce(html: string, nonce: string | null | undefined): string {
  if (!nonce || !/^[A-Za-z0-9+/_=-]+$/.test(nonce)) return html;
  // Only tags with no attributes at all (a bare inline script); never touch one that already has a nonce or a src.
  return html.replace(/<script>/g, `<script nonce="${nonce}">`);
}

/** The nonce of the current page, read from any nonced script tag (browsers hide the attribute but expose the property). */
export function pageNonce(): string | null {
  if (typeof document === "undefined") return null;
  const el = document.querySelector<HTMLScriptElement>("script[nonce]");
  return el?.nonce || null;
}
