/** Text sizes a student can choose; the choice stays on the device. */
export const TEXT_SIZES = ["normal", "large", "xlarge"] as const;
export type TextSize = typeof TEXT_SIZES[number];

export const TEXT_SIZE_KEY = "mugalim_text_size";

/** Anything unknown in the storage means the normal size. */
export const parseTextSize = (value: unknown): TextSize => TEXT_SIZES.find(size => size === value) ?? "normal";

export function readTextSize(): TextSize {
  try { return parseTextSize(window.localStorage.getItem(TEXT_SIZE_KEY)); } catch { return "normal"; }
}

export function saveTextSize(size: TextSize) {
  try {
    if (size === "normal") window.localStorage.removeItem(TEXT_SIZE_KEY);
    else window.localStorage.setItem(TEXT_SIZE_KEY, size);
  } catch { /* private mode: the size lasts until the page closes */ }
}

/** The styles in features.css follow this attribute of <html>; without it the page looks as always. */
export function applyTextSize(size: TextSize) {
  if (size === "normal") delete document.documentElement.dataset.textSize;
  else document.documentElement.dataset.textSize = size;
}
