import { TrailerPlayer, TrailerRenderSurface } from "@/components/trailer/trailer-player";

/**
 * /trailer            → the trailer preview with controls (play, mute, scrub).
 * /trailer?render=1   → a bare 1920×1080 stage for scripts/trailer/render.mjs to capture frame by frame.
 */
export default async function TrailerPage({ searchParams }: PageProps<"/trailer">) {
  const { render } = await searchParams;
  return render === "1" ? <TrailerRenderSurface /> : <TrailerPlayer />;
}
