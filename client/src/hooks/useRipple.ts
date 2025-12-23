import { useEffect } from "react";

export function useRipple(ref: { current: HTMLElement | null }) {
  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    // Create a ripple container that clips ripples within button bounds
    let rippleContainer = element.querySelector('.ripple-container') as HTMLElement;
    if (!rippleContainer) {
      rippleContainer = document.createElement("div");
      rippleContainer.className = "ripple-container";
      rippleContainer.style.cssText = `
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        overflow: hidden;
        border-radius: inherit;
        pointer-events: none;
        z-index: 0;
      `;
      element.appendChild(rippleContainer);
    }

    const handleClick = (e: MouseEvent) => {
      const ripple = document.createElement("span");
      const rect = element.getBoundingClientRect();
      
      // Calculate position relative to the button
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      
      ripple.className = "ripple";
      ripple.style.left = `${x}px`;
      ripple.style.top = `${y}px`;
      
      rippleContainer.appendChild(ripple);
      
      // Remove ripple after animation completes
      ripple.addEventListener("animationend", () => {
        ripple.remove();
      });
    };

    element.addEventListener("click", handleClick);
    
    return () => {
      element.removeEventListener("click", handleClick);
      // Clean up ripple container
      rippleContainer?.remove();
    };
  }, [ref]);
}
