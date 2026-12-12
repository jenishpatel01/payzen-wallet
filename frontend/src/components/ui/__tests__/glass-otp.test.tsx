// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GlassOTP, type GlassOTPStatus } from "@/components/ui/glass-otp";
import { sanitizeOtp } from "@/components/ui/glass-otp-utils/sanitize";

afterEach(cleanup);

const field = () => screen.getByLabelText("One-time code") as HTMLInputElement;
const slots = () => [...document.querySelectorAll<HTMLElement>("[data-slot]")];
const shown = () => slots().map((s) => s.textContent).join("");

function paste(text: string) {
  fireEvent.paste(field(), { clipboardData: { getData: () => text } });
}

/** What a screen does with GlassOTP: send the code, show the server's answer. */
function Harness({ verify }: { verify: (code: string) => Promise<void> }) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<GlassOTPStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  return (
    <GlassOTP
      value={code}
      onChange={(v) => {
        setCode(v);
        if (status === "error") setStatus("idle");
      }}
      status={status}
      message={message}
      onComplete={async (c) => {
        setStatus("verifying");
        try {
          await verify(c);
          setStatus("success");
          setMessage("Verified");
        } catch (err) {
          setStatus("error");
          setMessage((err as Error).message);
          setCode("");
        }
      }}
    />
  );
}

describe("GlassOTP", () => {
  it("waits for every digit before completing", async () => {
    const done = vi.fn();
    render(<GlassOTP onComplete={done} />);
    await userEvent.type(field(), "12345");
    expect(done).not.toHaveBeenCalled();
    expect(shown()).toBe("12345");
    expect(slots()[5]!.dataset.active).toBe("true");
  });

  it("completes once with the whole code", async () => {
    const done = vi.fn();
    render(<GlassOTP onComplete={done} />);
    await userEvent.type(field(), "1234567");
    expect(done).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledWith("123456");
    expect(field().value).toBe("123456");
  });

  it("takes a pasted code, ignoring spaces, dashes and words", () => {
    const done = vi.fn();
    render(<GlassOTP onComplete={done} />);
    paste("Your PAYZEN code: 482-913");
    expect(done).toHaveBeenCalledWith("482913");
    expect(shown()).toBe("482913");
  });

  it("refuses characters a code can't contain", async () => {
    const change = vi.fn();
    render(<GlassOTP onChange={change} />);
    await userEvent.type(field(), "a1b2-c3 ");
    expect(field().value).toBe("123");
    expect(sanitizeOtp("ab-12 cd", "alphanumeric", 6)).toBe("AB12CD");
    expect(sanitizeOtp("１２3", "numeric", 6)).toBe("3");
  });

  it("masks the code on screen without changing what is sent", async () => {
    const done = vi.fn();
    render(<GlassOTP mask onComplete={done} />);
    await userEvent.type(field(), "246810");
    expect(shown()).toBe("••••••");
    expect(field().type).toBe("password");
    expect(done).toHaveBeenCalledWith("246810");
  });

  it("does nothing while disabled", async () => {
    const change = vi.fn();
    render(<GlassOTP disabled onChange={change} />);
    expect(field().disabled).toBe(true);
    await userEvent.type(field(), "123");
    expect(change).not.toHaveBeenCalled();
  });

  it("locks the field while verifying and after success", () => {
    const { rerender } = render(<GlassOTP value="123456" status="verifying" />);
    expect(field().disabled).toBe(true);
    rerender(<GlassOTP value="123456" status="success" message="Verified" />);
    expect(field().disabled).toBe(true);
    expect(screen.getByText("Verified")).toBeTruthy();
    expect(document.querySelector("[data-status]")!.getAttribute("data-status")).toBe("success");
  });

  it("marks a wrong code as invalid and announces why", () => {
    render(<GlassOTP value="" status="error" message="That code isn't right." />);
    expect(field().getAttribute("aria-invalid")).toBe("true");
    const msg = document.getElementById(field().getAttribute("aria-describedby")!)!;
    expect(msg.getAttribute("aria-live")).toBe("polite");
    expect(msg.textContent).toContain("That code isn't right.");
  });

  it("locks an expired code and says so", () => {
    render(<GlassOTP value="" status="expired" message="This code has expired. Send a new one." />);
    expect(field().disabled).toBe(true);
    expect(screen.getByText(/expired/)).toBeTruthy();
  });

  it("shows the server's refusal, clears the code and lets the user try again", async () => {
    const verify = vi.fn().mockRejectedValueOnce(new Error("That code isn't right. 4 attempts left.")).mockResolvedValueOnce(undefined);
    render(<Harness verify={verify} />);
    await userEvent.type(field(), "111111");
    await act(async () => {});
    expect(screen.getByText(/4 attempts left/)).toBeTruthy();
    expect(field().value).toBe("");
    expect(field().disabled).toBe(false);
    await userEvent.type(field(), "222222");
    await act(async () => {});
    expect(verify).toHaveBeenNthCalledWith(2, "222222");
    expect(screen.getByText("Verified")).toBeTruthy();
  });

  it("reports a backend failure without accepting the code", async () => {
    const verify = vi.fn().mockRejectedValue(new Error("We couldn't check the code. Try again."));
    render(<Harness verify={verify} />);
    paste("123456");
    await act(async () => {});
    expect(screen.getByText(/couldn't check/)).toBeTruthy();
    expect(screen.queryByText("Verified")).toBeNull();
  });

  it("can be resubmitted with the same code after an error", async () => {
    const done = vi.fn();
    const { rerender } = render(<GlassOTP value="123456" onComplete={done} />);
    rerender(<GlassOTP value="" status="error" onComplete={done} />);
    rerender(<GlassOTP value="" status="idle" onComplete={done} onChange={() => {}} />);
    paste("123456");
    expect(done).toHaveBeenCalledWith("123456");
  });
});
