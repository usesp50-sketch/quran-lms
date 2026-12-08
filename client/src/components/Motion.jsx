import { useEffect } from "react";
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";

// Motion primitives adapted from the Vengeance UI (MIT) and Skiper UI
// interaction patterns, restyled for the academy's editorial design. They use
// the same Framer Motion engine as both libraries but no Tailwind classes.
const EASE = [0.22, 1, 0.36, 1];

export const fadeUp = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: EASE } },
};

export function Stagger({ children, className, delay = 0, style, as = "div", ...rest }) {
  const Comp = motion[as] || motion.div;
  return (
    <Comp
      className={className}
      style={style}
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: delay } } }}
      {...rest}
    >
      {children}
    </Comp>
  );
}

export function Item({ children, className, as = "div", style, ...rest }) {
  const Comp = motion[as] || motion.div;
  return (
    <Comp className={className} style={style} variants={fadeUp} {...rest}>
      {children}
    </Comp>
  );
}

// Counts a numeric value up on mount. Strings such as "100%" or "—" keep their
// suffix and fall back to plain text when there is no number to animate.
export function AnimatedNumber({ value, className }) {
  const reduce = useReducedMotion();
  const numeric = typeof value === "number" ? value : Number.parseFloat(String(value).replace(/[^\d.-]/g, ""));
  const suffix = typeof value === "string" ? String(value).replace(/^[\d.,\s-]+/, "") : "";
  const valid = Number.isFinite(numeric);
  const source = useMotionValue(valid && !reduce ? 0 : numeric || 0);
  const spring = useSpring(source, { stiffness: 90, damping: 22, mass: 0.6 });
  const text = useTransform(spring, (v) => `${Math.round(v)}${suffix}`);

  useEffect(() => {
    if (valid) source.set(numeric);
  }, [numeric, source, valid]);

  if (!valid) return <b className={className}>{value}</b>;
  return <motion.b className={className}>{text}</motion.b>;
}

export function PageFade({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.26, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
