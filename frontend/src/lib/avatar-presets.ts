/**
 * Built-in avatars. The server stores only the key (backend users/avatars.ts, same list); each
 * client draws it. Colours come from the PAYZEN palette: obsidian, emerald, mint, silver, paper.
 */
export const AVATAR_PRESETS = {
  emerald: { from: "#00C987", to: "#007A52", ink: "#F5F7F6", label: "Emerald" },
  mint: { from: "#8FF0C9", to: "#00C987", ink: "#101313", label: "Mint" },
  obsidian: { from: "#2A3130", to: "#101313", ink: "#8FF0C9", label: "Obsidian" },
  silver: { from: "#E3E8E6", to: "#A6B0AC", ink: "#101313", label: "Silver" },
  aurora: { from: "#8FF0C9", to: "#6C8CF5", ink: "#101313", label: "Aurora" },
  ocean: { from: "#3BB4E6", to: "#0E5E7E", ink: "#F5F7F6", label: "Ocean" },
  sunrise: { from: "#FFD38A", to: "#F0876A", ink: "#101313", label: "Sunrise" },
  dusk: { from: "#9C8CF0", to: "#3E2F7A", ink: "#F5F7F6", label: "Dusk" },
  forest: { from: "#3F8F5F", to: "#14352A", ink: "#D6F7E9", label: "Forest" },
  prism: { from: "#F0A6D8", to: "#8FF0C9", ink: "#101313", label: "Prism" },
  orbit: { from: "#101313", to: "#00C987", ink: "#F5F7F6", label: "Orbit" },
  paper: { from: "#FFFFFF", to: "#F5F7F6", ink: "#007A52", label: "Paper" },
} as const;

export type AvatarPreset = keyof typeof AVATAR_PRESETS;
export const PRESET_KEYS = Object.keys(AVATAR_PRESETS) as AvatarPreset[];
export const isPreset = (v: unknown): v is AvatarPreset => typeof v === "string" && Object.hasOwn(AVATAR_PRESETS, v);
