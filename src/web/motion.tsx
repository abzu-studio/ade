// Motion vocabulary: one spring for things that move, one ease for things that appear.
import type { ReactNode } from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';

export const spring: Transition = { type: 'spring', stiffness: 520, damping: 38, mass: 0.7 };
export const ease = [0.2, 0.9, 0.3, 1] as const;

export const Presence = ({ children }: { children: ReactNode }) => <AnimatePresence>{children}</AnimatePresence>;

/** Page entrance. Transform and opacity only, cleared at the end so fixed layers stay fixed. */
export function Page({ children }: { children: ReactNode }) {
  return (
    <motion.div className="page"
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}
      transition={{ duration: 0.32, ease }}>
      {children}
    </motion.div>
  );
}

/** Rows arrive in a short cascade on first render; capped so long lists stay quick. */
export const rise = (i: number) => ({
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.28, ease, delay: Math.min(i, 14) * 0.02 },
});

export { motion };
