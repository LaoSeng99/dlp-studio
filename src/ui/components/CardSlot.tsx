import { motion, useIsPresent, useReducedMotion } from 'motion/react';
import type { ReactNode, Ref } from 'react';
import { EASE } from '../motion/easing';
import s from './layout.module.css';

/** style.md §5: Motion's layout cannot scale with distance, so moves are a fixed 320ms. */
const layoutMove = (afterExit: boolean) => ({ duration: 0.32, ease: EASE.std, delay: afterExit ? 0.14 : 0 });

/** Outer layer: Motion owns this transform, so the inner `.card` keeps its hover transform. `ref` is for popLayout. */
export function CardSlot({ afterExit, children, ref }: { afterExit: boolean; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  const present = useIsPresent();
  const reduce = useReducedMotion();
  return (
    <motion.div
      ref={ref}
      layout
      className={s.slot}
      inert={!present}
      style={present ? undefined : { pointerEvents: 'none' }}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, ...(reduce ? {} : { x: 40 }), transition: { duration: 0.18, ease: EASE.in } }}
      transition={{ duration: reduce ? 0.15 : 0.5, ease: EASE.std, layout: layoutMove(afterExit) }}
    >
      {children}
    </motion.div>
  );
}

/** A section header in the shared grid; it only moves. */
export function SecSlot({ afterExit, className, children, ref }: { afterExit: boolean; className: string; children: ReactNode; ref?: Ref<HTMLDivElement> }) {
  return (
    <motion.div ref={ref} layout="position" className={className} transition={{ layout: layoutMove(afterExit) }}>
      {children}
    </motion.div>
  );
}
