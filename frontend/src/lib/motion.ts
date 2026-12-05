import type { Transition } from "framer-motion";

/**
 * Motion tokens taken from the Conicorn template's published appear
 * animations (framer "appear" data on conicorn.framer.ai):
 *  - nav:       y −40 → 0, tween 0.8s, ease [0.44, 0, 0.56, 1], delay 0.4
 *  - content:   y 20 → 0, spring stiffness 320 / damping 70 / mass 1
 *  - buttons:   y 40 → 0, same spring, delay 1.5
 *  - hero bg:   y 40 → 0, tween 1s, same ease, delay 0.2
 */
export const FRAMER_EASE = [0.44, 0, 0.56, 1] as const;
export const OUT_SOFT = [0.22, 1, 0.36, 1] as const;

export const templateSpring: Transition = { type: "spring", stiffness: 320, damping: 70, mass: 1 };

export const navEnter: Transition = { duration: 0.8, ease: FRAMER_EASE, delay: 0.4 };
export const heroBgEnter: Transition = { duration: 1, ease: FRAMER_EASE, delay: 0.2 };

export const riseIn = (delay = 0, distance = 20) => ({
  initial: { opacity: 0.001, y: distance },
  animate: { opacity: 1, y: 0 },
  transition: { ...templateSpring, delay },
});
