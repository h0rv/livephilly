// iPadOS can identify as a desktop Mac, even with a trackpad attached.
export const safeMode = new URLSearchParams(location.search).get("safe") === "1";
export const compact = safeMode || matchMedia("(pointer: coarse)").matches ||
  /iPhone|iPad|iPod|Android/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
