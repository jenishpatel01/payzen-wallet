import { useCallback, useState } from "react";

/**
 * Which slot of a one-time-code field is active. The field is one real input, so the caret is
 * always at the end of what was typed: the active slot is the next empty one, or the last slot
 * once the code is complete. Nothing is active while the input doesn't have focus.
 */
export function useActiveIndicator(length: number, filled: number) {
  const [focused, setFocused] = useState(false);
  const onFocus = useCallback(() => setFocused(true), []);
  const onBlur = useCallback(() => setFocused(false), []);
  const index = focused ? Math.min(filled, length - 1) : null;
  return { index, focused, complete: filled >= length, bind: { onFocus, onBlur } };
}
