import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useColorScheme } from "react-native";
import { useApp } from "@/store/app";
import { dark, light, type Palette } from "./tokens";

export * from "./tokens";

interface Theme {
  c: Palette;
  scheme: "dark" | "light";
}

const ThemeContext = createContext<Theme>({ c: dark, scheme: "dark" });

/** Resolves the Appearance setting (dark by default, system or light on request). */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const pref = useApp((s) => s.appearance);
  const system = useColorScheme();
  const scheme: "dark" | "light" = pref === "system" ? (system === "light" ? "light" : "dark") : pref;
  const value = useMemo(() => ({ c: scheme === "light" ? light : dark, scheme }), [scheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
