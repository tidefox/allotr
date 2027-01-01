import type { Money } from '@allotr/shared';
import { useRef, useState } from 'react';
import {
  formatMoney,
  formatSigned,
  type CurrencyDisplay,
} from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { figureSize } from './cubes.ts';
import {
  figureGlyph,
  letterGlyph,
  pixelRuns,
  pixelWidth,
  type PixelGlyph,
} from './pixel-font.ts';
import { useCubes } from './use-cubes.ts';
import { charsOf } from '@/lib/chars';

// Pixel figures (ADR 0041, docs/ui.md §4): left today, the amount being
// entered, one entry's amount and the logo. Everything else is type.

function Glyph({
  glyph,
  scale,
  turns = false,
}: {
  glyph: PixelGlyph;
  scale: number;
  /** It takes the place of another one, and is drawn row by row. */
  turns?: boolean;
}) {
  // As it was when it came: the glyphs that stay do not turn over later.
  const [turning] = useState(turns);
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${String(glyph.width)} 5`}
      shapeRendering="crispEdges"
      className={cn(
        'block shrink-0 overflow-visible fill-current',
        turning && 'glyph-turn',
      )}
      style={{
        width: `calc(var(--u) * ${String(glyph.width * scale)})`,
        height: `calc(var(--u) * ${String(5 * scale)})`,
      }}
    >
      <path d={glyph.path} />
    </svg>
  );
}

/** One digit, sign or separator, for a figure that is edited in place. */
export function PixelGlyphMark({
  char,
  scale,
}: {
  char: string;
  scale: 1 | 2;
}) {
  const glyph = figureGlyph(char);
  return glyph === null ? null : <Glyph glyph={glyph} scale={scale} />;
}

/**
 * A string in the pixel face, `scale` cubes a pixel: 5 cubes tall at 1.
 * What the face lacks, such as the currency sign, is type at the top. It is a
 * drawing, hidden from assistive technology: put the text beside it.
 */
export function PixelText({
  text,
  scale = 1,
  turns = false,
  className,
}: {
  text: string;
  scale?: 1 | 2;
  /** A digit that differs from the one before it is drawn row by row. */
  turns?: boolean;
  className?: string;
}) {
  const runs = pixelRuns(text);
  return (
    <span
      aria-hidden="true"
      className={cn('flex w-max gap-2', scale === 2 && 'gap-4', className)}
    >
      {runs.map((run, index) =>
        run.kind === 'glyph' ? (
          <Glyph
            // Counted from the end, where the places of two amounts line up.
            key={`${String(runs.length - index)} ${run.glyph.path}`}
            glyph={run.glyph}
            scale={scale}
            turns={turns}
          />
        ) : (
          <span
            key={index}
            className={cn(
              'leading-[calc(var(--u)*2)]',
              scale === 2 && 'text-big',
            )}
          >
            {run.text}
          </span>
        ),
      )}
    </span>
  );
}

/**
 * A figure in type, 5 cubes tall. It takes the width of its container and
 * steps down a size when it does not fit, so an amount is never cut.
 */
export function Figure({
  text,
  className,
}: {
  text: string;
  /** The colour and weight; medium `text` by default. */
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const { width } = useCubes(ref);
  return (
    <span
      ref={ref}
      className={cn(
        'block w-full min-w-0 truncate font-medium',
        figureSize(charsOf(text).length, width),
        'leading-10',
        className,
      )}
    >
      {text}
    </span>
  );
}

/**
 * One amount as the largest thing in its pane, 5 cubes tall: in pixels, or as
 * a `Figure` when the pixels do not fit its container. Assistive technology
 * always gets the text.
 */
export function PixelAmount({
  amount,
  signed = false,
  turns = false,
  mode = 'symbol',
  locale,
  className,
}: {
  /** Signed as it should read: an expense negative. */
  amount: Money;
  /** Writes `+` before money that came in. */
  signed?: boolean;
  /** When the amount changes, the digits that differ turn over. */
  turns?: boolean;
  mode?: CurrencyDisplay;
  locale?: string;
  /** The colour, `text` by default. */
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const { width } = useCubes(ref);
  const text = signed
    ? formatSigned(amount, mode, locale)
    : formatMoney(amount, mode, locale).replace('-', '−');
  const fits = pixelWidth(pixelRuns(text)) <= width;
  // Not as it first appears.
  const [first] = useState(text);
  const [changed, setChanged] = useState(false);
  if (!changed && text !== first) setChanged(true);
  return (
    <span ref={ref} className={cn('block h-10 w-full min-w-0', className)}>
      {fits ? (
        <>
          <span className="sr-only">{text}</span>
          <PixelText text={text} turns={turns && changed} />
        </>
      ) : (
        <Figure text={text} className="font-semibold" />
      )}
    </span>
  );
}

/** The name in pixels; `short` draws its first letter, for the rail. */
export function Logo({ short = false }: { short?: boolean }) {
  return (
    <span aria-hidden="true" className="flex gap-2">
      {charsOf(short ? 'A' : 'ALLOTR').map((char, index) => {
        const glyph = letterGlyph(char);
        return glyph === null ? null : (
          <Glyph key={index} glyph={glyph} scale={1} />
        );
      })}
    </span>
  );
}
