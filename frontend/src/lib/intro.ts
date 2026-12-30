/**
 * Shared between the server layout (boot script) and the client intro.
 * Kept out of any "use client" module so the server receives plain strings.
 */
export const INTRO_KEY = "pz-intro-seen";
/** localStorage key of the persisted preferences store (lib/store/prefs). */
export const PREFS_KEY = "payzen-prefs";

/**
 * Runs before first paint: marks whether the intro should play and applies the saved theme and Motion
 * setting (no flash, no animation that the setting turns off).
 */
export const introBootScript = `try{document.documentElement.dataset.intro=sessionStorage.getItem("${INTRO_KEY}")?"seen":"play"}catch(e){document.documentElement.dataset.intro="seen"}try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}try{var m=JSON.parse(localStorage.getItem("${PREFS_KEY}")||"{}").state.motion;if(m==="reduced"||m==="full")document.documentElement.dataset.motion=m}catch(e){}`;
