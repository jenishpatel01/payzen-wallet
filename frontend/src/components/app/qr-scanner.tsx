"use client";

import { useEffect, useRef, useState } from "react";
import { CameraOff, ScanLine } from "lucide-react";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

/** Strips URI schemes like `ethereum:0x…@1?value=…` down to the address/handle. */
export function parsePaymentUri(raw: string) {
  const value = raw.trim();
  const m = value.match(/^(?:ethereum|solana|bitcoin|payzen):(?:\/\/)?([^?@]+)/i);
  return (m ? m[1] : value).trim();
}

/**
 * Camera QR scanner. Uses the native BarcodeDetector where available; other
 * browsers get a clear message and can paste the address instead. The camera
 * stream is stopped as soon as the sheet closes.
 */
export function QrScanner({ open, onClose, onResult }: { open: boolean; onClose: () => void; onResult: (value: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"idle" | "starting" | "scanning" | "unsupported" | "denied">("idle");

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let cancelled = false;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;

    const start = async () => {
      setState("starting");
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("unsupported");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        if (!cancelled) setState("denied");
        return;
      }
      if (cancelled || !video.current) return;
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      if (!Ctor) {
        setState("unsupported");
        return;
      }
      setState("scanning");
      const detector = new Ctor({ formats: ["qr_code"] });
      const loop = async () => {
        if (cancelled || !video.current) return;
        try {
          const codes = await detector.detect(video.current);
          if (codes[0]?.rawValue) {
            onResult(parsePaymentUri(codes[0].rawValue));
            return;
          }
        } catch {
          /* frame not ready yet */
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    };
    void start();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      setState("idle");
    };
  }, [open, onResult]);

  return (
    <Sheet open={open} onClose={onClose} title="Scan a QR code" description="Point your camera at a wallet address or PAYZEN payment QR.">
      <div className="relative aspect-square overflow-hidden rounded-[1.75rem] bg-obsidian">
        <video ref={video} className="size-full object-cover" playsInline muted aria-label="Camera preview" />
        {state === "scanning" && (
          <div className="pointer-events-none absolute inset-10 rounded-3xl border-2 border-mint/70">
            <ScanLine className="absolute left-1/2 top-1/2 size-10 -translate-x-1/2 -translate-y-1/2 animate-pulse text-mint" />
          </div>
        )}
        {(state === "unsupported" || state === "denied") && (
          <div className="absolute inset-0 grid place-items-center p-8 text-center text-paper">
            <div>
              <CameraOff className="mx-auto size-8 text-silver" />
              <p className="mt-3 text-[15px] font-medium">{state === "denied" ? "Camera access was blocked" : "QR scanning isn't supported in this browser"}</p>
              <p className="mt-1 text-[13px] text-silver">
                {state === "denied" ? "Allow camera access in your browser settings, or paste the address instead." : "Paste the address or @username into the recipient field instead."}
              </p>
            </div>
          </div>
        )}
      </div>
      <Button variant="soft" block className="mt-4" onClick={onClose}>
        Enter address manually
      </Button>
    </Sheet>
  );
}
