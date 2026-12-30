import {
  ArrowDownLeft,
  ArrowUpRight,
  Bot,
  BriefcaseBusiness,
  ChartCandlestick,
  ChartPie,
  CreditCard,
  History,
  LayoutDashboard,
  QrCode,
  Repeat2,
  Settings,
  ShieldCheck,
  Sparkles,
  WalletCards,
} from "lucide-react";

export const APP_NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/portfolio", label: "Portfolio", icon: ChartPie },
  { href: "/my-portfolio", label: "My Portfolio", icon: BriefcaseBusiness },
  { href: "/markets", label: "Markets", icon: ChartCandlestick },
  { href: "/buy", label: "Buy & sell", icon: CreditCard },
  { href: "/activity", label: "Activity", icon: History },
  { href: "/send", label: "Send", icon: ArrowUpRight },
  { href: "/receive", label: "Receive", icon: ArrowDownLeft },
  { href: "/swap", label: "Swap", icon: Repeat2 },
  { href: "/payments", label: "Payments", icon: WalletCards },
  { href: "/copilot", label: "Copilot", icon: Sparkles },
  { href: "/assistant", label: "PAYZEN AI", icon: Bot },
  { href: "/security", label: "Security", icon: ShieldCheck },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export const MOBILE_NAV = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/markets", label: "Markets", icon: ChartCandlestick },
  { href: "/portfolio", label: "Portfolio", icon: ChartPie },
  { href: "/copilot", label: "Copilot", icon: Sparkles },
] as const;

/** Extra destinations in the mobile action sheet (things the bottom bar has no room for). */
export const MOBILE_MORE = [
  { href: "/assistant", label: "PAYZEN AI", icon: Bot },
  { href: "/my-portfolio", label: "My Portfolio", icon: BriefcaseBusiness },
  { href: "/activity", label: "Activity", icon: History },
  { href: "/security", label: "Security", icon: ShieldCheck },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export const QUICK_ACTIONS = [
  { label: "Buy crypto", href: "/buy", icon: CreditCard },
  { label: "Send", href: "/send", icon: ArrowUpRight },
  { label: "Receive", href: "/receive", icon: ArrowDownLeft },
  { label: "Swap", href: "/swap", icon: Repeat2 },
  { label: "Request payment", href: "/payments?tab=requests", icon: WalletCards },
  { label: "Scan QR", href: "/send?scan=1", icon: QrCode },
] as const;
