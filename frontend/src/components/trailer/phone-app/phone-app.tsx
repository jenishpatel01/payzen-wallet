import type { ReactNode } from "react";
import { PHONE_TIMES } from "../cues";
import { ease, seg } from "../motion";
import {
  AmountFooter,
  AmountScreen,
  AssetDetailScreen,
  AssetsScreen,
  FaceIdHud,
  HomeScreen,
  KEYBOARD_H,
  Keyboard,
  NotificationBanner,
  RecipientScreen,
  ReviewScreen,
  SCREEN,
  StatusBar,
  StatusScreen,
  TabBar,
  Touches,
} from "./screens";

/**
 * The PAYZEN app inside the trailer phone, as one continuous session driven by
 * phone time `u` (seconds from the start of the phone scene):
 *
 *   Home → (tab) Assets → (push) Ethereum → (push) Send: recipient → amount → review
 *   → Face ID → status → confirmed + notification
 *
 * Navigation mirrors the Expo app: tabs cross-fade, stack screens push from the
 * right with the previous screen parallaxing left, the decimal pad rises with
 * the amount step, and the status screen replaces the flow.
 */

const PUSH = 0.42;

type Layer = { id: string; at: number; mode: "fade" | "push" | "replace"; render: (u: number) => ReactNode };

export function PhoneApp({ u }: { u: number }) {
  const T = PHONE_TIMES;
  const homeScroll = 150 * seg(u, T.homeScroll[0], T.homeScroll[1], ease.ui);
  const tabFade = seg(u, T.toAssets, T.toAssets + 0.22, ease.inOut);

  const layers: Layer[] = [
    {
      id: "tabs",
      at: 0,
      mode: "replace",
      render: (uu) => (
        <>
          <div style={{ position: "absolute", inset: 0, opacity: 1 - tabFade }}>
            <HomeScreen u={uu} scroll={homeScroll} />
          </div>
          {tabFade > 0 ? (
            <div style={{ position: "absolute", inset: 0, opacity: tabFade }}>
              <AssetsScreen u={uu} />
            </div>
          ) : null}
          <TabBar active={tabFade > 0.5 ? 1 : 0} u={uu} />
        </>
      ),
    },
    { id: "detail", at: T.toDetail, mode: "push", render: (uu) => <AssetDetailScreen u={uu} /> },
    { id: "recipient", at: T.toRecipient, mode: "push", render: (uu) => <RecipientScreen u={uu} /> },
    {
      id: "amount",
      at: T.toAmount,
      mode: "push",
      render: (uu) => (
        <>
          <AmountScreen u={uu} />
          <AmountFooter u={uu} offset={keyboardOffset(uu)} />
        </>
      ),
    },
    { id: "review", at: T.toReview, mode: "push", render: (uu) => <ReviewScreen u={uu} /> },
    { id: "status", at: T.toStatus, mode: "replace", render: (uu) => <StatusScreen u={uu} /> },
  ];

  let top = 0;
  layers.forEach((l, i) => {
    if (u >= l.at) top = i;
  });
  const cur = layers[top]!;
  const p = top === 0 ? 1 : cur.mode === "push" ? seg(u, cur.at, cur.at + PUSH, ease.ui) : seg(u, cur.at, cur.at + 0.3, ease.out);
  const prev = top > 0 && p < 1 ? layers[top - 1]! : null;
  const kb = keyboardOffset(u);
  const showKb = kb < KEYBOARD_H;

  return (
    <div style={{ position: "absolute", inset: 0, width: SCREEN.W, height: SCREEN.H, overflow: "hidden", background: "#101313" }}>
      {prev ? (
        <div style={{ position: "absolute", inset: 0, transform: cur.mode === "push" ? `translateX(${(-0.3 * SCREEN.W * p).toFixed(1)}px)` : undefined }}>
          {prev.render(u)}
          <div style={{ position: "absolute", inset: 0, background: "#000", opacity: cur.mode === "push" ? 0.28 * p : 0, zIndex: 30 }} />
        </div>
      ) : null}
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: cur.mode === "push" ? `translateX(${(SCREEN.W * (1 - p)).toFixed(1)}px)` : cur.mode === "replace" && top > 0 ? `scale(${(0.97 + 0.03 * p).toFixed(4)})` : undefined,
          opacity: cur.mode === "replace" && top > 0 ? p : 1,
          boxShadow: cur.mode === "push" && p < 1 ? "-20px 0 40px rgba(0,0,0,0.5)" : undefined,
        }}
      >
        {cur.render(u)}
      </div>

      {showKb ? <Keyboard u={u} offset={kb} /> : null}
      <StatusBar />
      {!showKb || kb > KEYBOARD_H * 0.6 ? <div style={{ position: "absolute", left: 128, bottom: 8, width: 134, height: 5, borderRadius: 3, background: "rgba(245,247,246,0.9)", zIndex: 35 }} /> : null}
      <FaceIdHud u={u} />
      <NotificationBanner u={u} />
      <Touches u={u} />
    </div>
  );
}

/** Keyboard rises with the amount push and drops as the review screen pushes in. */
function keyboardOffset(u: number) {
  const up = seg(u, PHONE_TIMES.toAmount + 0.05, PHONE_TIMES.toAmount + 0.4, ease.ui);
  const down = seg(u, PHONE_TIMES.toReview, PHONE_TIMES.toReview + 0.32, ease.ui);
  return KEYBOARD_H * (1 - up + down);
}
