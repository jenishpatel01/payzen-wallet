import { fireEvent, render, screen } from "@testing-library/react-native";
import { Field } from "@/components/ui/Field";
import { networkLogo, tokenLogo } from "@/lib/logos";
import { applyOrder, exceeds, quantityFor, valueOf } from "@/lib/practice";

// A small stand-in for Reanimated, whose native half doesn't exist under Jest.
jest.mock("react-native-reanimated", () => {
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (c: unknown) => c },
    useSharedValue: (value: number) => ({ value, set() {} }),
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => false,
    withTiming: (v: number) => v,
  };
});
// Jest can't load Lucide's ES modules; the icons' drawing is not what is under test here.
jest.mock("@/components/icons", () => ({ Eye: () => null, EyeOff: () => null }));

describe("password field", () => {
  it("shows and hides what was typed", async () => {
    await render(<Field label="Password" value="Secret-123!" secureTextEntry />);
    const input = () => screen.getByLabelText("Password");
    expect(input().props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByLabelText("Show password"));
    expect(input().props.secureTextEntry).toBe(false);
    await fireEvent.press(screen.getByLabelText("Hide password"));
    expect(input().props.secureTextEntry).toBe(true);
  });

  it("adds no eye to ordinary fields", async () => {
    await render(<Field label="Email" value="a@b.test" />);
    expect(screen.queryByLabelText("Show email")).toBeNull();
  });
});

describe("logos", () => {
  it("has a coin and network logo for every wallet network", () => {
    for (const symbol of ["BTC", "ETH", "BNB", "SOL", "TRX", "AVAX", "POL"]) expect(tokenLogo(symbol)).toBeDefined();
    for (const id of ["ethereum-sepolia", "base-sepolia", "arbitrum-sepolia", "optimism-sepolia", "polygon-amoy", "bsc-testnet", "avalanche-fuji", "tron-nile", "solana-devnet", "bitcoin"])
      expect(networkLogo(id)).toBeDefined();
  });
});

describe("practice orders", () => {
  it("converts money to coin and back without floats, never rounding up", () => {
    expect(quantityFor("100", "46665")).toBe("0.00214293");
    expect(quantityFor("1", "0.00000368")).toBe("271739.13043478");
    expect(valueOf("0.3", "0.1")).toBe("0.03");
    expect(quantityFor("5", "0")).toBe("0");
  });

  it("adds buys, subtracts sells and refuses to sell more than is held", () => {
    const balance = applyOrder(applyOrder(applyOrder("0", "buy", "0.2"), "buy", "0.1"), "sell", "0.05");
    expect(balance).toBe("0.25");
    expect(applyOrder("0.1", "sell", "5")).toBe("0");
    expect(exceeds("0.25000001", "0.25")).toBe(true);
    expect(exceeds("0.25", "0.25")).toBe(false);
  });
});
