// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Sheet } from "@/components/ui/sheet";

afterEach(cleanup);

/** The usual caller: an inline onClose, and an input whose state lives in the parent. */
function Harness({ onClosed }: { onClosed?: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Sheet
        open={open}
        onClose={() => {
          onClosed?.();
          setOpen(false);
        }}
        title="Rename"
      >
        <label htmlFor="n">Name</label>
        <input id="n" value={name} onChange={(e) => setName(e.target.value)} />
      </Sheet>
    </>
  );
}

describe("Sheet", () => {
  it("keeps focus in a field while the parent re-renders on every keystroke", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("button", { name: "Open" }));
    await new Promise((r) => setTimeout(r, 60)); // the panel takes focus after 30 ms
    const input = screen.getByLabelText("Name") as HTMLInputElement;
    await user.click(input);
    for (const ch of "Savings") {
      await user.keyboard(ch);
      await new Promise((r) => setTimeout(r, 40));
    }
    expect(input.value).toBe("Savings");
    expect(document.activeElement).toBe(input);
  });

  it("closes on Escape and returns focus to the opener", async () => {
    const user = userEvent.setup();
    const onClosed = vi.fn();
    render(<Harness onClosed={onClosed} />);
    const opener = screen.getByRole("button", { name: "Open" });
    await user.click(opener);
    await new Promise((r) => setTimeout(r, 60));
    await user.keyboard("{Escape}");
    // (The exit animation doesn't run to the end in jsdom, so the panel itself isn't checked.)
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(opener);
  });
});
