import { useState, useEffect } from "react";

export type FontSize = "small" | "medium" | "large" | "x-large";

const FONT_SIZE_KEY = "app-font-size";

const fontSizeValues: Record<FontSize, string> = {
  small: "0.875rem",
  medium: "1rem",
  large: "1.125rem",
  "x-large": "1.25rem",
};

export function useFontSize() {
  const [fontSize, setFontSizeState] = useState<FontSize>(() => {
    const stored = localStorage.getItem(FONT_SIZE_KEY);
    return (stored as FontSize) || "medium";
  });

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--font-size-base", fontSizeValues[fontSize]);
    localStorage.setItem(FONT_SIZE_KEY, fontSize);
  }, [fontSize]);

  const setFontSize = (size: FontSize) => {
    setFontSizeState(size);
  };

  return {
    fontSize,
    setFontSize,
    fontSizeValues,
  };
}
