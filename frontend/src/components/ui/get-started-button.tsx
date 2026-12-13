"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { pageNonce, withScriptNonce } from "@/lib/security/frame-nonce";
import "./threeui-background.css";

/**
 * ThreeUI <GetStartedButton />, from the registered source (src/shaders/get-started-button/GetStartedButton.tsx,
 * SHA-256 4fc57597...). The scene is the canonical file, served from
 * /threeui/get-started-button.html (original SHA-256 b1dcac0a1e4c...). Edited at the site
 * owner's request: the label ("SIGN UP" is now a two-line "CREATE YOUR / WALLET", with aria-label, <title> and
 * the .label size/spacing adjusted to fit) and the page background (#222225 is now transparent, so the button
 * sits directly on the card). Everything else is the source verbatim.
 *
 * The only difference from the registered component: Next.js has no `?raw` import, so the document
 * is fetched once and handed to the sandboxed iframe as `srcDoc` (a `src` URL would be blocked by the
 * site's X-Frame-Options: DENY header). Behaviour, sandboxing and visibility pausing are unchanged.
 */
export type GetStartedButtonProps = {
  className?: string;
  style?: CSSProperties;
  /** Backdrop behind the button. The source uses #222225; pass "transparent" to sit on the page. */
  background?: string;
  /** Label lettering; a newline makes a line break. Defaults to the scene's two-line "CREATE YOUR / WALLET". */
  label?: string;
  /** Pass -1 to keep the frame out of the Tab order when a real control stands in for keyboard users. */
  frameTabIndex?: number;
};

const SOURCE_URL = "/threeui/get-started-button.html";
let sourcePromise: Promise<string> | null = null;
function loadSource(): Promise<string> {
  sourcePromise ??= fetch(SOURCE_URL)
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .catch((e) => {
      sourcePromise = null;
      throw e;
    });
  return sourcePromise;
}

export function GetStartedButton({ className = "", style, background = "#222225", label, frameTabIndex }: GetStartedButtonProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [documentVisible, setDocumentVisible] = useState(true);
  const [hostVisible, setHostVisible] = useState(true);
  const [ready, setReady] = useState(false);
  const [sourceDocument, setSourceDocument] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      setHostVisible(entry?.isIntersecting ?? true);
    }, { rootMargin: "80px" });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const update = () => setDocumentVisible(!document.hidden);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const mounted = hostVisible && documentVisible;

  // fetch the scene document the first time the button is near the viewport
  useEffect(() => {
    if (!mounted || sourceDocument) return undefined;
    let live = true;
    loadSource()
      .then((t) => {
        if (live) setSourceDocument(t);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [mounted, sourceDocument]);

  // swap the lettering (and the accessible names) when a different label is asked for
  const frameDocument = useMemo(() => {
    if (sourceDocument === null) return sourceDocument;
    // The frame inherits the page's CSP, so its inline script needs the page's nonce to run.
    const doc = withScriptNonce(sourceDocument, pageNonce());
    if (!label) return doc;
    const flat = label.replace(/\n/g, " ");
    const cap = flat.charAt(0) + flat.slice(1).toLowerCase();
    return doc
      .replace(">CREATE YOUR\nWALLET<", `>${label.toUpperCase()}<`)
      .replace('aria-label="Create your wallet"', `aria-label="${cap}"`)
      .replace("<title>Create your wallet</title>", `<title>${cap}</title>`);
  }, [sourceDocument, label]);

  const showFrame = mounted && frameDocument !== null;

  // reset `ready` whenever the frame mounts / unmounts (adjusted during render, not in an effect)
  const [frameShown, setFrameShown] = useState(showFrame);
  if (frameShown !== showFrame) {
    setFrameShown(showFrame);
    setReady(false);
  }

  return (
    <div
      ref={hostRef}
      className={`threeui-background get-started-button${className ? ` ${className}` : ""}`}
      role="group"
      aria-label="Interactive liquid-chrome Get Started button"
      data-state={!showFrame ? "paused" : ready ? "ready" : "loading"}
      style={{
        position: "relative",
        overflow: "hidden",
        background,
        pointerEvents: "auto",
        ...style,
      }}
    >
      {showFrame ? (
        <iframe
          title="Get Started liquid-chrome button"
          srcDoc={frameDocument ?? undefined}
          sandbox="allow-scripts"
          tabIndex={frameTabIndex}
          loading="eager"
          onLoad={() => setReady(true)}
          style={{
            position: "absolute",
            inset: 0,
            display: "block",
            width: "100%",
            height: "100%",
            border: 0,
            background: "transparent",
            // keep the frame's colour scheme light so the browser never paints an opaque backdrop in dark mode
            colorScheme: "light",
            opacity: ready ? 1 : 0,
            pointerEvents: ready ? "auto" : "none",
            transition: "opacity 240ms ease-out",
          }}
        />
      ) : null}
    </div>
  );
}
