import { useEffect, useState } from "react";
import { useSpring, useMotionValue, useMotionValueEvent } from "framer-motion";

interface UseCountUpOptions {
  end: number;
  duration?: number;
  start?: number;
}

export function useCountUp({ end, duration = 800, start = 0 }: UseCountUpOptions) {
  const motionValue = useMotionValue(start);
  const springValue = useSpring(motionValue, {
    stiffness: 100,
    damping: 30,
    duration: duration,
  });

  const [displayValue, setDisplayValue] = useState(start);

  useMotionValueEvent(springValue, "change", (latest) => {
    setDisplayValue(latest);
  });

  useEffect(() => {
    motionValue.set(end);
  }, [end, motionValue]);

  return displayValue;
}
