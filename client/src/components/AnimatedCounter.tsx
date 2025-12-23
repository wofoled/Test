import { motion, useSpring, useTransform } from "framer-motion";
import { useEffect } from "react";

interface AnimatedCounterProps {
  value: number;
  duration?: number;
  decimals?: number;
  className?: string;
  "data-testid"?: string;
}

export function AnimatedCounter({ 
  value, 
  duration = 800, 
  className = "",
  decimals = 0,
  "data-testid": dataTestId,
}: AnimatedCounterProps) {
  const spring = useSpring(0, {
    stiffness: 100,
    damping: 30,
    duration: duration,
  });

  const display = useTransform(spring, (current) =>
    decimals > 0 
      ? current.toFixed(decimals)
      : Math.round(current).toLocaleString()
  );

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  return (
    <motion.span className={className} data-testid={dataTestId}>
      {display}
    </motion.span>
  );
}
