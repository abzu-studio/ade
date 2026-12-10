// The Adê mark: the word "adê" set on the same dot matrix as the screen.
// Ink dots are the letters; the circumflex is the only lit dot group, in signal orange,
// so the accent that makes the name Adê is also the pilot light of the object.

const A = ['.....', '.....', '.....', '.###.', '....#', '.####', '#...#', '.####'];
const D = ['....#', '....#', '....#', '.####', '#...#', '#...#', '#...#', '.####'];
const E = ['..^..', '.^.^.', '.....', '.###.', '#...#', '#####', '#....', '.####'];

const COLS = 5;
const ROWS = 8;
const GAP = 1;

type Dot = { x: number; y: number; kind: 'ink' | 'hat' | 'off' };

function layout(letters: string[][]): Dot[] {
  const dots: Dot[] = [];
  letters.forEach((rows, li) => {
    const ox = li * (COLS + GAP);
    rows.forEach((row, y) => [...row].forEach((c, x) => {
      dots.push({ x: ox + x, y, kind: c === '#' ? 'ink' : c === '^' ? 'hat' : 'off' });
    }));
  });
  return dots;
}

const WORD = layout([A, D, E]);
const MONO = layout([E]);

/** `height` sets the size; `grid` shows the unlit dots, like the screen at rest. */
export function Wordmark({ height = 18, grid = false, mono = false, ink = 'currentColor', off = 'var(--line)' }: {
  height?: number; grid?: boolean; mono?: boolean; ink?: string; off?: string;
}) {
  const dots = mono ? MONO : WORD;
  const w = mono ? COLS : 3 * COLS + 2 * GAP;
  return (
    <svg className="wordmark" viewBox={`0 0 ${w} ${ROWS}`} height={height} width={(height * w) / ROWS} role="img" aria-label="Adê">
      {dots.map((d, i) => {
        if (d.kind === 'off' && !grid) return null;
        const fill = d.kind === 'ink' ? ink : d.kind === 'hat' ? 'var(--sig)' : off;
        return <circle key={i} cx={d.x + 0.5} cy={d.y + 0.5} r={d.kind === 'off' ? 0.28 : 0.4} fill={fill} className={d.kind === 'hat' ? 'hat' : undefined} />;
      })}
    </svg>
  );
}

/** Where this web's source code is (AGPL-3.0 section 13: whoever uses it over the network can get it).
 *  The URL comes from package.json `repository`, or ADE_SOURCE_URL at build time for a modified copy. */
export function SourceLink({ label }: { label: string }) {
  return <a className="srclink" href={__SOURCE__} target="_blank" rel="noreferrer">{label}</a>;
}
