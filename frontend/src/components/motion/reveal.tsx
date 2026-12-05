"use client";

import { motion, type HTMLMotionProps } from "framer-motion";
import { templateSpring } from "@/lib/motion";

interface RevealProps extends HTMLMotionProps<"div"> {
  delay?: number;
  distance?: number;
  /** Adds the soft blur-in seen on the template's trailing cards */
  blur?: boolean;
  amount?: number;
}

/**
 * Scroll-triggered rise-in with the template's spring (320 / 70).
 * Reduced motion is handled globally by <MotionConfig reducedMotion="user">,
 * which drops the transform and keeps a plain fade.
 */
export function Reveal({ delay = 0, distance = 24, blur = false, amount = 0.25, children, ...props }: RevealProps) {
  return (
    <motion.div
      initial={{ opacity: 0.001, y: distance, filter: blur ? "blur(8px)" : "blur(0px)" }}
      whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      viewport={{ once: true, amount }}
      transition={{ ...templateSpring, delay }}
      {...props}
    >
      {children}
    </motion.div>
  );
}
