import type { CSSProperties, ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  AtSign,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  CircleUserRound,
  ClipboardPaste,
  Clock3,
  Delete,
  Eye,
  Fingerprint,
  History,
  House,
  Network,
  ScanLine,
  Search,
  Settings2,
  SlidersHorizontal,
  Star,
  WalletCards,
  X,
} from "lucide-react";
import { PHONE_TAPS, PHONE_TIMES } from "../cues";
import { bump, ease, seg } from "../motion";
import { Mark } from "../parts/timed-logo";
import {
  AssetIcon,
  CHANGE_PCT,
  CHANGE_VALUE,
  CONTACTS,
  Card,
  ETH_MAIN,
  FEE,
  FEE_MAX,
  FROM_ADDRESS,
  HAIR,
  HOLDINGS,
  INSET_BOTTOM,
  INSET_TOP,
  MONO,
  SEND_AMOUNT,
  TOTAL,
  TO_ADDRESS,
  Txt,
  c,
  chartPath,
  fiat,
  pct,
  radius,
  sampleSeries,
  shortAddress,
  space,
  token,
  value,
  type Holding,
} from "./kit";

const W = 390;
const H = 844;

/** PressScale: the pressed control shrinks briefly around its tap. */
function press(u: number, label: string, to = 0.94) {
  const tap = PHONE_TAPS.find((x) => x.label === label);
  if (!tap) return 1;
  return 1 - (1 - to) * bump(u, tap.u + 0.02, 0.13);
}

/* ───────────────────────── Shared chrome ───────────────────────── */

export function StatusBar() {
  return (
    <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 54, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 34px 0 44px", zIndex: 30, color: c.text }}>
      <span style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 700, fontSize: 16, letterSpacing: -0.2 }}>9:41</span>
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <rect key={i} x={i * 5} y={9 - i * 3} width="3.2" height={3 + i * 3} rx="1" fill={c.text} />
          ))}
        </svg>
        <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden>
          <path d="M8 11.2 5.6 8.6a3.4 3.4 0 0 1 4.8 0z" fill={c.text} />
          <path d="M3.6 6.6a6.3 6.3 0 0 1 8.8 0l-1.2 1.3a4.6 4.6 0 0 0-6.4 0z" fill={c.text} />
          <path d="M1.4 4.3a9.4 9.4 0 0 1 13.2 0l-1.2 1.3a7.6 7.6 0 0 0-10.8 0z" fill={c.text} />
        </svg>
        <svg width="27" height="13" viewBox="0 0 27 13" aria-hidden>
          <rect x="0.5" y="0.5" width="23" height="12" rx="3.6" fill="none" stroke={c.text} strokeOpacity="0.4" />
          <rect x="2" y="2" width="17" height="9" rx="2.2" fill={c.text} />
          <path d="M25 4.4v4.2c.8-.3 1.3-1.1 1.3-2.1s-.5-1.8-1.3-2.1z" fill={c.text} fillOpacity="0.4" />
        </svg>
      </span>
    </div>
  );
}

const TABS = [
  { label: "Home", Icon: House },
  { label: "Assets", Icon: WalletCards },
  { label: "Swap", Icon: ArrowLeftRight },
  { label: "Activity", Icon: History },
  { label: "Profile", Icon: CircleUserRound },
];

export function TabBar({ active, u }: { active: number; u: number }) {
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", background: c.bg, borderTop: `${HAIR}px solid ${c.border}`, paddingTop: 6, paddingBottom: INSET_BOTTOM, zIndex: 20 }}>
      {TABS.map(({ label, Icon }, i) => {
        const focused = i === active;
        const s = label === "Assets" ? press(u, "Assets tab", 0.92) : 1;
        return (
          <div key={label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, minHeight: 48, justifyContent: "center", transform: `scale(${s})` }}>
            <div style={{ width: 52, height: 30, borderRadius: 15, display: "grid", placeItems: "center", marginBottom: 2, background: focused ? c.accentSoft : "transparent" }}>
              <Icon size={22} color={focused ? c.accent : c.textTertiary} strokeWidth={focused ? 2.3 : 1.9} />
            </div>
            <Txt v="micro" col={focused ? "text" : "textTertiary"} style={{ letterSpacing: 0.2 }}>
              {label}
            </Txt>
          </div>
        );
      })}
    </div>
  );
}

/** Stack-screen header (mobile/src/components/ui/Screen.tsx). */
function Header({ title, nav = "back", right }: { title: string; nav?: "back" | "close"; right?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", padding: `${INSET_TOP + 4}px ${space.md}px ${space.sm}px` }}>
      <div style={{ width: 72, height: 44, display: "flex", alignItems: "center" }}>
        <div style={{ width: 44, height: 44, display: "grid", placeItems: "center", marginLeft: -4 }}>{nav === "close" ? <X size={22} color={c.text} /> : <ChevronLeft size={26} color={c.text} />}</div>
      </div>
      <Txt v="title3" center style={{ flex: 1 }}>
        {title}
      </Txt>
      <div style={{ width: 72, display: "flex", justifyContent: "flex-end", paddingRight: 8 }}>{right}</div>
    </div>
  );
}

function Steps({ current }: { current: 1 | 2 | 3 | 4 }) {
  const LABELS = ["Asset", "Recipient", "Amount", "Review"];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: space.sm, marginBottom: space.xl }}>
      <div style={{ display: "flex", gap: 6 }}>
        {LABELS.map((l, i) => (
          <div key={l} style={{ flex: 1, height: 3, borderRadius: 2, background: i < current ? c.accent : c.surfaceHigh }} />
        ))}
      </div>
      <Txt v="caption" col="textSecondary">
        Step {current} of 4 · {LABELS[current - 1]}
      </Txt>
    </div>
  );
}

function Button({ label, icon, disabled, scale = 1, loading, spin = 0, variant = "primary" }: { label: string; icon?: ReactNode; disabled?: boolean; scale?: number; loading?: boolean; spin?: number; variant?: "primary" | "secondary" | "ghost" }) {
  const bg = variant === "primary" ? c.accent : variant === "secondary" ? c.surfaceHigh : "transparent";
  return (
    <div style={{ height: 54, borderRadius: radius.lg, background: bg, display: "flex", alignItems: "center", justifyContent: "center", gap: space.sm, opacity: disabled ? 0.4 : 1, transform: `scale(${scale})` }}>
      {loading ? (
        <Spinner color={variant === "primary" ? c.onAccent : c.text} t={spin} />
      ) : (
        <>
          {icon}
          <Txt v="title3" col={variant === "primary" ? "onAccent" : "text"} style={{ fontWeight: 700 }}>
            {label}
          </Txt>
        </>
      )}
    </div>
  );
}

/** Activity indicator; its rotation comes from film time. */
function Spinner({ color, t }: { color: string; t: number }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" style={{ transform: `rotate(${Math.floor(t * 12) * 45}deg)` }} aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x="10" y="1.5" width="2.2" height="5.5" rx="1.1" fill={color} opacity={0.25 + (i / 8) * 0.75} transform={`rotate(${i * 45} 11 11)`} />
      ))}
    </svg>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: `${space.md}px ${space.xl}px ${INSET_BOTTOM}px`, borderTop: `${HAIR}px solid ${c.border}`, background: c.bg, display: "flex", flexDirection: "column", gap: space.sm, zIndex: 10 }}>{children}</div>;
}

function Notice({ children, title }: { children: string; title?: string }) {
  return (
    <div style={{ display: "flex", gap: space.md, padding: `${space.md}px ${space.lg}px`, borderRadius: radius.md, background: c.warningSoft }}>
      <AlertTriangle size={18} color={c.warning} style={{ marginTop: 1, flexShrink: 0 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {title ? (
          <Txt v="small" style={{ color: c.warning, fontWeight: 700 }}>
            {title}
          </Txt>
        ) : null}
        <Txt v="small" col="textSecondary" style={{ whiteSpace: "normal" }}>
          {children}
        </Txt>
      </div>
    </div>
  );
}

function Change({ v, withIcon }: { v: number; withIcon?: boolean }) {
  const neg = v < 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
      {withIcon ? <ArrowUpRight size={14} color={neg ? c.negative : c.positive} /> : null}
      <Txt v="small" col={neg ? "negative" : "positive"} tabular>
        {pct(v)}
      </Txt>
    </div>
  );
}

function AssetRow({ h, scale = 1, opacity = 1, y = 0 }: { h: Holding; scale?: number; opacity?: number; y?: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: space.md, padding: `${space.md}px 0`, minHeight: 64, boxSizing: "border-box", transform: `translateY(${y}px) scale(${scale})`, opacity }}>
      <AssetIcon symbol={h.symbol} networkId={h.networkId} />
      <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: space.sm }}>
          <Txt v="body">{h.symbol}</Txt>
          <div style={{ padding: "1px 6px", borderRadius: 6, background: c.surfaceHigh }}>
            <Txt v="caption" col="textTertiary">
              {h.networkName}
            </Txt>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: space.sm }}>
          <Txt v="small" col="textSecondary" tabular>
            {fiat(h.price, h.price < 1 ? 4 : 2)}
          </Txt>
          <Change v={h.change24h} />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
        <Txt v="body" tabular>
          {fiat(value(h))}
        </Txt>
        <Txt v="small" col="textSecondary" tabular>
          {token(h.balance, h.symbol)}
        </Txt>
      </div>
    </div>
  );
}

function QuickAction({ label, icon, primary, scale = 1 }: { label: string; icon: ReactNode; primary?: boolean; scale?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: space.sm, minWidth: 64, transform: `scale(${scale})` }}>
      <div style={{ width: 54, height: 54, borderRadius: 27, display: "grid", placeItems: "center", background: primary ? c.accent : c.surfaceRaised, border: `${HAIR}px solid ${primary ? c.accent : c.border}`, boxShadow: primary ? "0 6px 24px -6px rgba(0,201,135,0.55)" : undefined }}>{icon}</div>
      <Txt v="caption" col="textSecondary">
        {label}
      </Txt>
    </div>
  );
}

function ChartCard({ height, draw, range, seed, n, vol }: { height: number; draw: number; range: string; seed: number; n: number; vol: number }) {
  const w = W - space.xl * 2 - space.lg * 2;
  const { line, area } = chartPath(sampleSeries(n, vol, seed), w, height);
  const len = 900;
  return (
    <Card style={{ display: "flex", flexDirection: "column", gap: space.md }}>
      <div style={{ height: 18 }} />
      <svg width={w} height={height} style={{ display: "block", overflow: "visible" }} aria-hidden>
        <defs>
          <linearGradient id={`cf-${seed}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={c.positive} stopOpacity={0.22} />
            <stop offset="1" stopColor={c.positive} stopOpacity={0} />
          </linearGradient>
          <clipPath id={`cc-${seed}`}>
            <rect x="0" y="-10" width={w * draw} height={height + 20} />
          </clipPath>
        </defs>
        <path d={area} fill={`url(#cf-${seed})`} clipPath={`url(#cc-${seed})`} />
        <path d={line} stroke={c.positive} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={`${len * draw} ${len * 2}`} pathLength={len} />
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 4 }}>
        {["1D", "1W", "1M", "1Y", "ALL"].map((r) => (
          <div key={r} style={{ flex: 1, height: 30, borderRadius: radius.pill, display: "grid", placeItems: "center", background: r === range ? c.surfaceHigh : "transparent" }}>
            <Txt v="small" col={r === range ? "text" : "textTertiary"}>
              {r}
            </Txt>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ───────────────────────── Screens ───────────────────────── */

export function HomeScreen({ u, scroll }: { u: number; scroll: number }) {
  const count = seg(u, PHONE_TIMES.balanceCount[0], PHONE_TIMES.balanceCount[1], ease.out);
  const draw = seg(u, 0.75, 1.9, ease.inOut);
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, display: "flex", alignItems: "center", justifyContent: "space-between", padding: `${INSET_TOP + 6}px ${space.md}px ${space.xs}px`, background: c.bg, zIndex: 5 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 2, width: 100 }}>
          <div style={{ width: 44, height: 44, display: "grid", placeItems: "center" }}>
            <Settings2 size={21} color={c.text} />
          </div>
          <Mark size={22} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 14px", height: 36, borderRadius: radius.pill, background: c.surface, border: `${HAIR}px solid ${c.border}` }}>
          <Txt v="small">Main Wallet</Txt>
          <ChevronDown size={14} color={c.textSecondary} />
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 2, width: 100 }}>
          <div style={{ width: 44, height: 44, display: "grid", placeItems: "center" }}>
            <ScanLine size={21} color={c.text} />
          </div>
          <div style={{ width: 44, height: 44, display: "grid", placeItems: "center", position: "relative" }}>
            <Bell size={21} color={c.text} />
            <span style={{ position: "absolute", top: 10, right: 11, width: 9, height: 9, borderRadius: 5, background: c.accent, border: `2px solid ${c.bg}` }} />
          </div>
        </div>
      </div>

      <div style={{ position: "absolute", top: 113, left: space.xl, right: space.xl, transform: `translateY(${-scroll}px)` }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: `${space.lg}px 0` }}>
          <div style={{ display: "flex", alignItems: "center", gap: space.sm }}>
            <Txt v="small" col="textSecondary">
              Total balance
            </Txt>
            <Eye size={16} color={c.textSecondary} />
          </div>
          <Txt v="balance" tabular>
            {fiat(TOTAL * count)}
          </Txt>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 12px", borderRadius: radius.pill, background: c.accentSoft, marginTop: 2, opacity: seg(u, 1.3, 1.7) }}>
            <Txt v="small" col="positive" tabular>
              +{fiat(CHANGE_VALUE)} · {pct(CHANGE_PCT)}
            </Txt>
            <Txt v="small" col="textSecondary">
              24h
            </Txt>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-around", padding: `0 ${space.sm}px ${space.lg}px` }}>
          <QuickAction primary label="Send" icon={<ArrowUpRight size={22} color={c.onAccent} />} />
          <QuickAction label="Receive" icon={<ArrowDownLeft size={22} color={c.text} />} />
          <QuickAction label="Swap" icon={<ArrowLeftRight size={22} color={c.text} />} />
          <QuickAction label="Pay" icon={<AtSign size={22} color={c.text} />} />
        </div>
        <div style={{ marginBottom: space.xl }}>
          <ChartCard height={120} draw={draw} range="1W" seed={7} n={56} vol={0.009} />
        </div>
        <div style={{ display: "flex", gap: space.xl, borderBottom: `${HAIR}px solid ${c.border}`, marginBottom: space.md }}>
          {["Tokens", "Activity"].map((l, i) => (
            <div key={l} style={{ paddingBottom: 10, borderBottom: i === 0 ? `2px solid ${c.accent}` : "2px solid transparent" }}>
              <Txt v="body" col={i === 0 ? "text" : "textTertiary"}>
                {l}
              </Txt>
            </div>
          ))}
        </div>
        {HOLDINGS.slice(0, 6).map((h, i) => (
          <AssetRow key={h.key} h={h} opacity={seg(u, 0.35 + i * 0.07, 0.75 + i * 0.07)} y={(1 - seg(u, 0.35 + i * 0.07, 0.85 + i * 0.07, ease.out)) * 14} />
        ))}
      </div>
    </div>
  );
}

export function AssetsScreen({ u }: { u: number }) {
  const t0 = PHONE_TIMES.toAssets;
  const scroll = 40 * seg(u, t0 + 0.55, t0 + 1.1, ease.ui);
  const ethIndex = HOLDINGS.indexOf(ETH_MAIN);
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <div style={{ position: "relative", zIndex: 5, background: c.bg }}>
        <Header title="Assets" right={<Eye size={18} color={c.textSecondary} />} />
      </div>
      <div style={{ position: "absolute", top: 115 + space.sm, left: space.xl, right: space.xl, transform: `translateY(${-scroll}px)` }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 2, marginBottom: space.lg }}>
          <Txt v="small" col="textSecondary">
            Portfolio value
          </Txt>
          <Txt v="title1" tabular>
            {fiat(TOTAL)}
          </Txt>
        </div>
        <div style={{ display: "flex", alignItems: "center", border: `1px solid ${c.border}`, background: c.surface, borderRadius: radius.md, padding: `0 ${space.md}px`, minHeight: 52, boxSizing: "border-box", gap: space.sm }}>
          <Txt v="body" col="textTertiary" style={{ flex: 1, fontSize: 15 }}>
            Search assets
          </Txt>
          <Search size={16} color={c.textTertiary} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: space.sm, marginTop: space.md, marginBottom: space.sm, height: 34 }}>
          {["All", "Favorites"].map((l, i) => (
            <div key={l} style={{ padding: "0 14px", height: 32, borderRadius: radius.pill, display: "grid", placeItems: "center", background: i === 0 ? c.text : c.surface, border: `${HAIR}px solid ${c.border}` }}>
              <Txt v="small" style={{ color: i === 0 ? c.bg : c.textSecondary }}>
                {l}
              </Txt>
            </div>
          ))}
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 12px", height: 34, borderRadius: radius.pill, background: c.surface, border: `${HAIR}px solid ${c.border}` }}>
            <Network size={15} color={c.textSecondary} />
            <Txt v="small" col="textSecondary">
              All networks
            </Txt>
          </div>
          <div style={{ width: 34, height: 34, borderRadius: 17, display: "grid", placeItems: "center", background: c.surface, border: `${HAIR}px solid ${c.border}` }}>
            <SlidersHorizontal size={16} color={c.textSecondary} />
          </div>
        </div>
        {HOLDINGS.map((h, i) => (
          <AssetRow
            key={h.key}
            h={h}
            opacity={seg(u, t0 + 0.08 + i * 0.05, t0 + 0.4 + i * 0.05)}
            y={(1 - seg(u, t0 + 0.08 + i * 0.05, t0 + 0.5 + i * 0.05, ease.out)) * 12}
            scale={i === ethIndex ? press(u, "Ethereum row", 0.975) : 1}
          />
        ))}
      </div>
    </div>
  );
}

export function AssetDetailScreen({ u }: { u: number }) {
  const t0 = PHONE_TIMES.toDetail;
  const h = ETH_MAIN;
  const draw = seg(u, t0 + 0.35, t0 + 1.3, ease.inOut);
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <Header title="Ethereum" right={<Star size={22} color={c.textSecondary} />} />
      <div style={{ padding: `${space.sm}px ${space.xl}px 0` }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6, padding: `${space.lg}px 0` }}>
          <AssetIcon symbol="ETH" networkId="ethereum" size={52} />
          <Txt v="small" col="textSecondary">
            ETH · Ethereum
          </Txt>
          <Txt v="balance" tabular>
            {fiat(h.price)}
          </Txt>
          <Change v={h.change24h} withIcon />
        </div>
        <div style={{ marginBottom: space.xl }}>
          <ChartCard height={150} draw={draw} range="1M" seed={11} n={60} vol={0.014} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-around", padding: `0 ${space.sm}px ${space.lg}px` }}>
          <QuickAction primary label="Send" icon={<ArrowUpRight size={22} color={c.onAccent} />} scale={press(u, "Send")} />
          <QuickAction label="Receive" icon={<ArrowDownLeft size={22} color={c.text} />} />
          <QuickAction label="Swap" icon={<ArrowLeftRight size={22} color={c.text} />} />
        </div>
        <Txt v="title3" style={{ marginBottom: space.md }}>
          Your holdings
        </Txt>
        <Card style={{ display: "flex", flexDirection: "column", gap: space.md }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <Txt v="small" col="textSecondary">
              Available
            </Txt>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
              <Txt v="body" tabular>
                {token(h.balance, "ETH")}
              </Txt>
              <Txt v="small" col="textSecondary" tabular>
                {fiat(value(h))}
              </Txt>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

export function RecipientScreen({ u }: { u: number }) {
  const pasted = u >= PHONE_TIMES.pasted;
  const flash = bump(u, PHONE_TIMES.pasted + 0.12, 0.3);
  const warn = seg(u, PHONE_TIMES.warning, PHONE_TIMES.warning + 0.35, ease.out);
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <Header title="Send" />
      <div style={{ padding: `${space.sm}px ${space.xl}px 0` }}>
        <Steps current={2} />
        <div style={{ display: "flex", alignItems: "center", gap: space.sm, marginBottom: space.lg }}>
          <AssetIcon symbol="ETH" networkId="ethereum" size={28} />
          <Txt v="body">ETH on Ethereum</Txt>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <Txt v="small" col="textSecondary">
            Recipient
          </Txt>
          <div style={{ display: "flex", alignItems: "center", border: `1px solid ${pasted ? `rgba(0,201,135,${0.35 + 0.65 * flash})` : c.border}`, background: c.surface, borderRadius: radius.md, padding: `0 ${space.md}px`, minHeight: 52, boxSizing: "border-box", gap: space.sm, boxShadow: flash > 0 ? `0 0 0 ${3 * flash}px rgba(0,201,135,0.18)` : undefined }}>
            <div style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
              {pasted ? (
                <div style={{ fontFamily: MONO, fontSize: 15, color: c.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", background: flash > 0 ? `rgba(0,201,135,${0.18 * flash})` : undefined, borderRadius: 4 }}>{TO_ADDRESS}</div>
              ) : (
                <Txt v="body" col="textTertiary" style={{ fontWeight: 500 }}>
                  Address or @username
                </Txt>
              )}
            </div>
            <div style={{ display: "flex", gap: space.xs }}>
              <div style={{ width: 34, height: 34, borderRadius: 17, display: "grid", placeItems: "center", background: c.surfaceHigh, transform: `scale(${press(u, "Paste address", 0.88)})` }}>
                <ClipboardPaste size={16} color={c.text} />
              </div>
              <div style={{ width: 34, height: 34, borderRadius: 17, display: "grid", placeItems: "center", background: c.surfaceHigh }}>
                <ScanLine size={16} color={c.text} />
              </div>
            </div>
          </div>
        </div>
        <div style={{ marginTop: space.md, opacity: warn, transform: `translateY(${(1 - warn) * -8}px)`, height: warn > 0 ? undefined : 0, overflow: "hidden" }}>
          <Notice>First time sending to this address. Make sure it can receive ETH on Ethereum.</Notice>
        </div>
        <div style={{ marginTop: space.xxl }}>
          <Txt v="title3" style={{ marginBottom: space.sm }}>
            Contacts
          </Txt>
          {CONTACTS.map((ct) => (
            <div key={ct.name} style={{ display: "flex", alignItems: "center", gap: space.md, padding: `${space.md}px 0`, minHeight: 56 }}>
              <div style={{ width: 40, height: 40, borderRadius: 20, background: c.surfaceHigh, display: "grid", placeItems: "center" }}>
                <Txt v="small" style={{ fontWeight: 700 }}>
                  {ct.name
                    .split(" ")
                    .map((p) => p[0])
                    .join("")}
                </Txt>
              </div>
              <div>
                <Txt v="body">{ct.name}</Txt>
                <Txt v="small" col="textSecondary">
                  {ct.sub}
                </Txt>
              </div>
            </div>
          ))}
        </div>
      </div>
      <Footer>
        <Button label="Continue" disabled={!pasted} scale={press(u, "Continue", 0.96)} />
      </Footer>
    </div>
  );
}

const KEY_ROWS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [".", "0", "⌫"],
];
const KEY_SUB: Record<string, string> = { "2": "ABC", "3": "DEF", "4": "GHI", "5": "JKL", "6": "MNO", "7": "PQRS", "8": "TUV", "9": "WXYZ" };
export const KEYBOARD_H = 270;

/** iOS decimal pad (dark). Keys light up as they are tapped. */
export function Keyboard({ u, offset }: { u: number; offset: number }) {
  const keyTaps = PHONE_TAPS.filter((x) => x.kind === "key");
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: KEYBOARD_H, transform: `translateY(${offset}px)`, background: "rgba(43,43,45,0.98)", padding: "6px 6px 0", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 6, zIndex: 25 }}>
      {KEY_ROWS.map((row, r) => (
        <div key={r} style={{ display: "flex", gap: 6 }}>
          {row.map((k) => {
            const hit = keyTaps.find((x) => x.label === k);
            const lit = hit ? bump(u, hit.u + 0.03, 0.12) : 0;
            const fn = k === "." || k === "⌫";
            return (
              <div key={k} style={{ flex: 1, height: 46, borderRadius: 6, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: fn ? "transparent" : `rgba(${108 + 60 * lit},${108 + 60 * lit},${112 + 60 * lit},${0.55 + 0.3 * lit})`, boxShadow: fn ? undefined : "0 1px 0 rgba(0,0,0,0.35)" }}>
                {k === "⌫" ? (
                  <Delete size={22} color="#fff" strokeWidth={1.7} />
                ) : (
                  <>
                    <span style={{ fontFamily: "var(--font-trailer-sans)", fontSize: k === "." ? 30 : 25, lineHeight: k === "." ? "20px" : "28px", color: "#fff", fontWeight: 400 }}>{k}</span>
                    {KEY_SUB[k] ? <span style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 9.5, letterSpacing: 1.6, color: "#fff", fontWeight: 600 }}>{KEY_SUB[k]}</span> : null}
                  </>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <div style={{ flex: 1, display: "flex", justifyContent: "center", alignItems: "flex-end", paddingBottom: 8 }}>
        <div style={{ width: 134, height: 5, borderRadius: 3, background: "rgba(255,255,255,0.85)" }} />
      </div>
    </div>
  );
}

export function AmountScreen({ u }: { u: number }) {
  const typed = PHONE_TAPS.filter((x) => x.kind === "key" && u >= x.u + 0.04)
    .map((x) => x.label)
    .join("");
  const amount = typed;
  const fiatVal = amount && amount !== "1." ? Number(amount) * ETH_MAIN.price : amount === "1." ? ETH_MAIN.price : 0;
  const caret = Math.floor(u * 2.2) % 2 === 0;
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <Header title="Send" />
      <div style={{ padding: `${space.sm}px ${space.xl}px 0` }}>
        <Steps current={3} />
        <Txt v="small" col="textSecondary" center>
          To {shortAddress(TO_ADDRESS)}
        </Txt>
        <div style={{ height: 230, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: space.lg }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: space.sm }}>
            <span style={{ fontFamily: "var(--font-trailer-sans)", fontWeight: 600, fontSize: 48, lineHeight: "58px", color: amount ? c.text : c.textTertiary, fontVariantNumeric: "tabular-nums" }}>
              {amount || "0"}
            </span>
            <span style={{ width: 2, height: 44, background: c.accent, opacity: caret ? 1 : 0, alignSelf: "center", marginLeft: -6 }} />
            <Txt v="title2" col="textSecondary">
              ETH
            </Txt>
          </div>
          <Txt v="small" col="textSecondary" tabular>
            {fiatVal ? `≈ ${fiat(fiatVal)}` : " "}
          </Txt>
          <div style={{ display: "flex", gap: space.sm }}>
            {["25%", "50%", "75%", "Max"].map((p) => (
              <div key={p} style={{ padding: "8px 16px", borderRadius: radius.pill, background: c.surface, border: `${HAIR}px solid ${c.border}` }}>
                <Txt v="small">{p}</Txt>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The Review button sits above the keyboard on the amount step. */
export function AmountFooter({ u, offset }: { u: number; offset: number }) {
  const amount = PHONE_TAPS.some((x) => x.kind === "key" && u >= x.u + 0.04);
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: KEYBOARD_H, padding: `${space.md}px ${space.xl}px ${space.lg}px`, background: c.bg, borderTop: `${HAIR}px solid ${c.border}`, transform: `translateY(${offset}px)`, zIndex: 24 }}>
      <Txt v="small" col="textSecondary" center style={{ marginBottom: space.md, marginTop: -44, height: 32 }}>
        Available: {token(ETH_MAIN.balance, "ETH")} on Ethereum
      </Txt>
      <Button label="Review" disabled={!amount} scale={press(u, "Review", 0.96)} />
    </div>
  );
}

export function ReviewScreen({ u }: { u: number }) {
  const signing = u >= PHONE_TAPS.find((x) => x.label === "Confirm and sign")!.u + 0.08;
  const total = (Number(SEND_AMOUNT) + Number(FEE)).toFixed(5).replace(/0+$/, "");
  const rows: { label: string; value: string; sub?: string; emphasis?: boolean }[] = [
    { label: "To", value: shortAddress(TO_ADDRESS, 8, 6) },
    { label: "Network", value: "Ethereum" },
    { label: "From", value: shortAddress(FROM_ADDRESS, 8, 6) },
    { label: "Network fee", value: `≈ ${token(FEE, "ETH")}`, sub: `Up to ${token(FEE_MAX, "ETH")} · estimate` },
    { label: "Total", value: `${total} ETH`, emphasis: true },
  ];
  const secondsLeft = Math.max(0, 30 - Math.floor((u - PHONE_TIMES.toReview) * 1));
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <Header title="Review" />
      <div style={{ padding: `${space.sm}px ${space.xl}px 0` }}>
        <Steps current={4} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, marginBottom: space.xl }}>
          <Txt v="small" col="textSecondary">
            You&apos;re sending
          </Txt>
          <Txt v="title1" tabular>
            {SEND_AMOUNT} ETH
          </Txt>
          <Txt v="small" col="textSecondary" tabular>
            ≈ {fiat(Number(SEND_AMOUNT) * ETH_MAIN.price)}
          </Txt>
        </div>
        <div style={{ borderRadius: radius.lg, border: `${HAIR}px solid ${c.border}`, background: c.surface, padding: `0 ${space.lg}px` }}>
          {rows.map((r, i) => (
            <div key={r.label} style={{ display: "flex", alignItems: "flex-start", gap: space.md, padding: `${space.md}px 0`, borderTop: i ? `${HAIR}px solid ${c.border}` : undefined }}>
              <Txt v="small" col="textSecondary" style={{ width: 104 }}>
                {r.label}
              </Txt>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                <Txt v={r.emphasis ? "title3" : "body"} tabular>
                  {r.value}
                </Txt>
                {r.sub ? (
                  <Txt v="caption" col="textTertiary">
                    {r.sub}
                  </Txt>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: space.lg, display: "flex", flexDirection: "column", gap: space.sm }}>
          <Txt v="small" col="textSecondary">
            Fee speed
          </Txt>
          <div style={{ display: "flex", padding: 3, borderRadius: radius.md, background: c.surface, border: `${HAIR}px solid ${c.border}` }}>
            {["Slow", "Standard", "Fast"].map((l) => (
              <div key={l} style={{ flex: 1, height: 34, borderRadius: radius.sm, display: "grid", placeItems: "center", background: l === "Standard" ? c.surfaceHigh : "transparent" }}>
                <Txt v="small" col={l === "Standard" ? "text" : "textTertiary"}>
                  {l}
                </Txt>
              </div>
            ))}
          </div>
          <Txt v="caption" col="textTertiary">
            Fee estimate valid for {secondsLeft}s · EIP-1559
          </Txt>
        </div>
      </div>
      <Footer>
        <Button label="Confirm and sign" icon={<Fingerprint size={18} color={c.onAccent} />} scale={press(u, "Confirm and sign", 0.96)} loading={signing} spin={u} />
      </Footer>
    </div>
  );
}

/** System Face ID prompt (drawn as iOS shows it: glyph, scan, then a check). */
export function FaceIdHud({ u }: { u: number }) {
  const [a, b] = PHONE_TIMES.faceId;
  const vis = Math.min(seg(u, a, a + 0.1), 1 - seg(u, b - 0.08, b + 0.05));
  if (vis <= 0) return null;
  const done = seg(u, a + 0.38, a + 0.5, ease.out);
  const scan = (u - a) * 7;
  const glyph = "#ffffff";
  return (
    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", zIndex: 40, opacity: vis }}>
      <div style={{ width: 156, height: 156, borderRadius: 30, background: "rgba(38,40,40,0.82)", backdropFilter: "blur(20px)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, transform: `scale(${0.9 + 0.1 * seg(u, a, a + 0.15, ease.out)})` }}>
        <svg width="74" height="74" viewBox="0 0 74 74" aria-hidden>
          <g stroke={done > 0 ? `rgba(255,255,255,${1 - done})` : glyph} strokeWidth="3.4" strokeLinecap="round" fill="none" opacity={1 - done} style={{ transform: `rotate(${Math.sin(scan) * 4}deg)`, transformOrigin: "37px 37px" }}>
            <path d="M4 20V12a8 8 0 0 1 8-8h8M54 4h8a8 8 0 0 1 8 8v8M70 54v8a8 8 0 0 1-8 8h-8M20 70h-8a8 8 0 0 1-8-8v-8" />
            <path d="M25 26v5M49 26v5M37 27v15h-3M28 50c5 4 13 4 18 0" />
          </g>
          <path d="M20 38l11 11 23-24" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray="60" strokeDashoffset={60 * (1 - done)} />
        </svg>
        <span style={{ fontFamily: "var(--font-trailer-sans)", fontSize: 15, fontWeight: 600, color: "#fff" }}>Face ID</span>
      </div>
    </div>
  );
}

export function StatusScreen({ u }: { u: number }) {
  const s = PHONE_TIMES.steps;
  const states = s.map((t, i) => (u >= t + (i === 3 ? 0 : 0) ? "done" : i > 0 && u >= s[i - 1]! ? "active" : "todo"));
  const confirmed = u >= PHONE_TIMES.confirmed;
  const pop = seg(u, PHONE_TIMES.confirmed, PHONE_TIMES.confirmed + 0.26, ease.out);
  const confs = Math.min(12, Math.max(0, Math.floor((u - s[2]!) / ((s[3]! - s[2]!) / 12))));
  const labels = ["Signed on this device", "Broadcast to the network", "Included in a block", "Confirmed"];
  return (
    <div style={{ position: "absolute", inset: 0, background: c.bg, overflow: "hidden" }}>
      <Header title="Status" nav="close" />
      <div style={{ padding: `${space.sm}px ${space.xl}px 0` }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: space.md, padding: `${space.xxl}px 0` }}>
          <div style={{ transform: `scale(${confirmed ? 0.6 + 0.4 * pop : 1})`, height: 64 }}>{confirmed ? <CheckCircle2 size={64} color={c.accent} strokeWidth={1.6} /> : <Clock3 size={64} color={c.warning} strokeWidth={1.6} />}</div>
          <Txt v="title1" center>
            {confirmed ? "Confirmed" : "Waiting for confirmations"}
          </Txt>
          <Txt v="body" col="textSecondary" center>
            {SEND_AMOUNT} ETH on Ethereum
          </Txt>
        </div>
        <Card>
          {labels.map((l, i) => {
            const st = states[i];
            const bg = st === "done" ? c.accent : st === "active" ? c.warning : c.surfaceHigh;
            return (
              <div key={l} style={{ display: "flex", gap: space.md }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{ width: 22, height: 22, borderRadius: 11, background: bg, display: "grid", placeItems: "center", opacity: st === "active" ? 0.55 + 0.45 * Math.abs(Math.cos(u * 4.5)) : 1 }}>{st === "done" ? <Check size={12} color={c.onAccent} strokeWidth={3} /> : null}</div>
                  {i < 3 ? <div style={{ width: 2, flex: 1, margin: "2px 0", minHeight: 18, background: st === "done" ? c.accent : c.border }} /> : null}
                </div>
                <div style={{ flex: 1, paddingBottom: i < 3 ? space.lg : 0, display: "flex", flexDirection: "column", gap: 2 }}>
                  <Txt v="body" col={st === "todo" ? "textTertiary" : "text"}>
                    {l}
                  </Txt>
                  {i === 3 && !confirmed ? (
                    <Txt v="small" col="textSecondary">
                      {confs} of 12 confirmations
                    </Txt>
                  ) : null}
                </div>
              </div>
            );
          })}
        </Card>
      </div>
      <Footer>
        <Button label="Done" />
        <Button label="View details" variant="ghost" />
      </Footer>
    </div>
  );
}

/** Push notification banner (the app notifies when a transfer confirms). */
export function NotificationBanner({ u }: { u: number }) {
  const [a, b] = PHONE_TIMES.notification;
  const p = Math.min(seg(u, a, a + 0.35, ease.out), 1 - seg(u, b - 0.25, b, ease.in));
  if (p <= 0) return null;
  return (
    <div style={{ position: "absolute", top: 54, left: 10, right: 10, zIndex: 45, transform: `translateY(${(1 - p) * -110}px)`, opacity: Math.min(1, p * 1.4) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px", borderRadius: 22, background: "rgba(44,48,47,0.86)", backdropFilter: "blur(24px)", boxShadow: "0 10px 30px rgba(0,0,0,0.45)" }}>
        <div style={{ width: 38, height: 38, borderRadius: 9, background: c.bg, display: "grid", placeItems: "center", border: `${HAIR}px solid ${c.borderStrong}`, flexShrink: 0 }}>
          <Mark size={24} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <Txt v="small" style={{ fontWeight: 700 }}>
              Transfer confirmed
            </Txt>
            <Txt v="caption" col="textSecondary">
              now
            </Txt>
          </div>
          <Txt v="small" col="textSecondary">
            {SEND_AMOUNT} ETH on Ethereum · 12 of 12 confirmations
          </Txt>
        </div>
      </div>
    </div>
  );
}

/** Touch indicator: a soft fingertip that lands, presses and leaves a ripple. */
export function Touches({ u }: { u: number }) {
  return (
    <>
      {PHONE_TAPS.map((tp) => {
        const d = u - tp.u;
        if (d < -0.22 || d > 0.55) return null;
        const approach = seg(d, -0.22, 0, ease.out);
        const leave = seg(d, 0.12, 0.4);
        const ripple = seg(d, 0, 0.5, ease.out);
        const pressS = 1 - 0.18 * bump(d, 0.02, 0.1);
        const style: CSSProperties = { position: "absolute", left: tp.x, top: tp.y, width: 0, height: 0, zIndex: 50, pointerEvents: "none" };
        return (
          <div key={`${tp.label}-${tp.u}`} style={style}>
            <div style={{ position: "absolute", left: -21, top: -21, width: 42, height: 42, borderRadius: 21, background: "rgba(255,255,255,0.22)", border: "1.5px solid rgba(255,255,255,0.55)", boxShadow: "0 0 18px rgba(255,255,255,0.25)", opacity: approach * (1 - leave), transform: `scale(${(1.35 - 0.35 * approach) * pressS})` }} />
            {d >= 0 ? <div style={{ position: "absolute", left: -21, top: -21, width: 42, height: 42, borderRadius: 21, border: `2px solid rgba(143,240,201,${0.7 * (1 - ripple)})`, transform: `scale(${1 + ripple * 1.6})` }} /> : null}
          </div>
        );
      })}
    </>
  );
}

export const SCREEN = { W, H };
