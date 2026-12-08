"use client";

import { useRef, type ElementType } from "react";
import { motion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { useSafeReducedMotion } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";

/**
 * Scroll-linked text reveal, as in the template's "001 · who we are" block
 * (characters brighten from a dim tone to full ink as you scroll) and its
 * section headings (word by word). The full sentence is exposed to assistive
 * tech once; the animated spans are aria-hidden.
 */
export function ScrollText({
  text,
  as = "p",
  by = "char",
  className,
  dimOpacity = 0.18,
  offset = ["start 0.85", "end 0.5"],
}: {
  text: string;
  as?: ElementType;
  by?: "char" | "word";
  className?: string;
  dimOpacity?: number;
  offset?: [string, string];
}) {
  const ref = useRef<HTMLElement>(null);
  const reduced = useSafeReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: offset as unknown as ["start end", "end start"],
  });
  const Tag = as as ElementType;

  if (reduced) {
    return (
      <Tag ref={ref} className={className}>
        {text}
      </Tag>
    );
  }

  const words = text.split(" ");
  const total = by === "char" ? text.replace(/ /g, "").length : words.length;
  let index = 0;

  return (
    <Tag ref={ref} className={cn("relative", className)}>
      <span className="sr-only">{text}</span>
      {words.map((word, wi) => {
        const wordNode =
          by === "word" ? (
            <Unit key={wi} progress={scrollYProgress} index={index++} total={total} dim={dimOpacity}>
              {word}
            </Unit>
          ) : (
            <span key={wi} className="inline-block whitespace-nowrap" aria-hidden>
              {[...word].map((ch, ci) => (
                <Unit key={ci} progress={scrollYProgress} index={index++} total={total} dim={dimOpacity}>
                  {ch}
                </Unit>
              ))}
            </span>
          );
        return (
          <span key={wi} aria-hidden>
            {wordNode}
            {wi < words.length - 1 ? " " : ""}
          </span>
        );
      })}
    </Tag>
  );
}

function Unit({
  progress,
  index,
  total,
  dim,
  children,
}: {
  progress: MotionValue<number>;
  index: number;
  total: number;
  dim: number;
  children: string;
}) {
  const start = index / total;
  const end = Math.min(1, start + 1.5 / total + 0.02);
  const opacity = useTransform(progress, [start, end], [dim, 1]);
  return (
    <motion.span aria-hidden style={{ opacity }}>
      {children}
    </motion.span>
  );
}
