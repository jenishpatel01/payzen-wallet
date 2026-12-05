/**
 * Shared between the server layout (boot script) and the client intro.
 * Kept out of any "use client" module so the server receives plain strings.
 */
export const INTRO_KEY = "pz-intro-seen";

/** Runs before first paint: marks whether the intro should play and applies the saved theme (no flash). */
export const introBootScript = `try{document.documentElement.dataset.intro=sessionStorage.getItem("${INTRO_KEY}")?"seen":"play"}catch(e){document.documentElement.dataset.intro="seen"}try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`;
