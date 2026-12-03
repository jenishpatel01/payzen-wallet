import { resetTokenFromInput } from "@/lib/links";
import { routeForNotification } from "@/lib/push";

// Native modules aren't needed for these pure functions (jest hoists the mocks above the imports).
jest.mock("expo-notifications", () => ({}));
jest.mock("expo-secure-store", () => ({}));

describe("password reset links", () => {
  const token = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab";
  it("accepts the emailed link or the bare token", () => {
    expect(resetTokenFromInput(`https://app.payzen.example/reset-password?token=${token}`)).toBe(token);
    expect(resetTokenFromInput(`payzen://account/reset?token=${token}&x=1`)).toBe(token);
    expect(resetTokenFromInput(`  ${token}  `)).toBe(token);
  });
  it("rejects anything else", () => {
    expect(resetTokenFromInput("https://evil.example/?tok=abc")).toBeNull();
    expect(resetTokenFromInput("short")).toBeNull();
    expect(resetTokenFromInput(`${token}<script>`)).toBeNull();
  });
});

describe("notification routing", () => {
  const id = "6f1c2b9e-1d2a-4b3c-8d4e-5f6a7b8c9d0e";
  it("opens the transaction, payments or security screen from opaque ids only", () => {
    expect(routeForNotification({ kind: "transaction", transactionId: id })).toBe(`/tx/${id}`);
    expect(routeForNotification({ kind: "payment", paymentRequestId: id })).toBe("/payments");
    expect(routeForNotification({ kind: "security" })).toBe("/security");
    expect(routeForNotification(undefined)).toBe("/notifications");
  });
  it("ignores anything that isn't an id (no injected routes)", () => {
    expect(routeForNotification({ transactionId: "../settings" })).toBe("/notifications");
    expect(routeForNotification({ transactionId: "https://evil.example" })).toBe("/notifications");
  });
});
