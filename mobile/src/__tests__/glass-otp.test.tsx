import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { GlassOTP, sanitizeOtp, type GlassOTPStatus } from "@/components/ui/GlassOTP";

// A small stand-in for Reanimated, whose native half doesn't exist under Jest.
jest.mock("react-native-reanimated", () => {
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: { View, createAnimatedComponent: (c: unknown) => c },
    useSharedValue: (value: number) => ({ value }),
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => true,
    withSpring: (v: number) => v,
    withTiming: (v: number) => v,
    withSequence: (...v: number[]) => v[v.length - 1],
  };
});

const input = () => screen.getByTestId("glass-otp-input");

function Field(props: { status?: GlassOTPStatus; message?: string | null; disabled?: boolean; mask?: boolean; onComplete?: (v: string) => void }) {
  const [value, setValue] = useState("");
  return <GlassOTP value={value} onChange={setValue} {...props} />;
}

describe("GlassOTP (app)", () => {
  it("cleans what is typed or pasted", () => {
    expect(sanitizeOtp("Code: 482-913 thanks", "numeric", 6)).toBe("482913");
    expect(sanitizeOtp("ab-12 cd", "alphanumeric", 6)).toBe("AB12CD");
    expect(sanitizeOtp("12345678", "numeric", 6)).toBe("123456");
  });

  it("waits for all six digits, then completes once", async () => {
    const done = jest.fn();
    await render(<Field onComplete={done} />);
    await fireEvent.changeText(input(), "12345");
    expect(done).not.toHaveBeenCalled();
    await fireEvent.changeText(input(), "123456");
    await fireEvent.changeText(input(), "123456");
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("123456");
  });

  it("accepts a pasted or autofilled message", async () => {
    const done = jest.fn();
    await render(<Field onComplete={done} />);
    await fireEvent.changeText(input(), "Your PAYZEN code is 482913");
    expect(done).toHaveBeenCalledWith("482913");
    expect(input().props.value).toBe("482913");
  });

  it("drops letters from a numeric code", async () => {
    await render(<Field />);
    await fireEvent.changeText(input(), "a1b2c3");
    expect(input().props.value).toBe("123");
  });

  it("masks the code", async () => {
    await render(<Field mask />);
    await fireEvent.changeText(input(), "2468");
    expect(input().props.secureTextEntry).toBe(true);
    // The slots are hidden from screen readers (the input carries the value), so include them here.
    expect(screen.getAllByText("•", { includeHiddenElements: true })).toHaveLength(4);
    for (const d of ["2", "4", "6", "8"]) expect(screen.queryByText(d, { includeHiddenElements: true })).toBeNull();
  });

  it("is read-only while disabled, verifying, verified or expired", async () => {
    for (const p of [{ disabled: true }, { status: "verifying" as const }, { status: "success" as const }, { status: "expired" as const }]) {
      const done = jest.fn();
      const { unmount } = await render(<Field {...p} onComplete={done} />);
      expect(input().props.editable).toBe(false);
      await fireEvent.changeText(input(), "123456");
      expect(done).not.toHaveBeenCalled();
      await unmount();
    }
  });

  it("announces errors and expiry", async () => {
    const { rerender } = await render(<GlassOTP value="" onChange={() => {}} status="error" message="That code isn't right." />);
    expect(screen.getByTestId("glass-otp-message").props.accessibilityLiveRegion).toBe("polite");
    expect(screen.getByText("That code isn't right.")).toBeTruthy();
    await rerender(<GlassOTP value="" onChange={() => {}} status="expired" message="This code has expired." />);
    expect(screen.getByText("This code has expired.")).toBeTruthy();
  });

  it("lets the same code be sent again after the server refused it", async () => {
    const done = jest.fn();
    const { rerender } = await render(<GlassOTP value="" onChange={() => {}} onComplete={done} />);
    await fireEvent.changeText(input(), "111111");
    await rerender(<GlassOTP value="" onChange={() => {}} onComplete={done} status="error" message="Wrong code" />);
    await rerender(<GlassOTP value="" onChange={() => {}} onComplete={done} status="idle" />);
    await act(async () => {
      fireEvent.changeText(input(), "111111");
    });
    expect(done).toHaveBeenCalledTimes(2);
  });
});
