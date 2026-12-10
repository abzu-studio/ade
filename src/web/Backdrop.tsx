// The abzu field behind the modules, and the glass of the keys that sit on it (see field.ts).
import { useEffect, useRef } from 'react';
import { startField } from './field';

export function Backdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => (ref.current && startField(ref.current)) || undefined, []);
  return <canvas ref={ref} className="backdrop" aria-hidden="true" />;
}
