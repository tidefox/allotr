import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { figureSize } from '@/components/cubes';
import { figureGlyph } from '@/components/pixel-font';
import { PixelGlyphMark } from '@/components/pixels';
import { useCubes } from '@/components/use-cubes';
import { currencySign, typeAmount } from '@/features/quick-entry/amount-text';
import type { EntryKind } from '@/features/quick-entry/draft';
import { cn } from '@/lib/utils';

// The amount of the log panel: a real input with its own text made invisible,
// under the same characters drawn in pixels (docs/ui.md §3 "Log panel"). The
// browser keeps the editing, the selection and the accessible value; this
// draws them.

const signs: Record<EntryKind, string> = {
  expense: '−',
  income: '+',
  transfer: '',
};

type Cell = Readonly<{ char: string; scale: 1 | 2 }>;

/** Whole units at `scale`, decimals and their point always at one. */
function cellsOf(text: string, scale: 1 | 2): Cell[] {
  let decimals = false;
  return Array.from(text, (char) => {
    if (char === '.') decimals = true;
    return { char, scale: decimals ? 1 : scale };
  });
}

const GAP = 1;
const glyphWidth = ({ char, scale }: Cell) =>
  (figureGlyph(char)?.width ?? 1) * scale + GAP;

/** Takes no room: it stands in the gap before the character that follows. */
function Caret({ scale }: { scale: 1 | 2 | null }) {
  return (
    <span
      className={cn('relative w-0 self-end', scale === null ? 'h-10' : '-mr-2')}
    >
      <span
        className={cn(
          'absolute bottom-0 w-0.5 bg-text',
          scale === null ? '-left-px' : '-left-1.25',
          scale === 2 ? 'h-20' : 'h-10',
        )}
      />
    </span>
  );
}

export function LogAmount({
  ref,
  label,
  value,
  onChange,
  kind,
  currency,
  locale,
  invalid,
  describedBy,
  onKeyDown,
}: {
  ref: Ref<{ focus: () => void }>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  kind: EntryKind;
  currency: string;
  locale: string;
  invalid: boolean;
  describedBy: string;
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLLabelElement>(null);
  const caretAt = useRef<number | null>(null);
  const { width } = useCubes(box);
  const [selection, setSelection] = useState<readonly [number, number]>([0, 0]);
  const [focused, setFocused] = useState(false);

  const read = () => {
    const el = input.current;
    if (el !== null)
      setSelection([el.selectionStart ?? 0, el.selectionEnd ?? 0]);
  };
  const focus = () => {
    const el = input.current;
    if (el === null) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    read();
  };
  useImperativeHandle(ref, () => ({ focus }));

  // First thing in the panel, in the same frame, so that the keyboard of a
  // phone comes up with the tap that opened it.
  useLayoutEffect(focus, []);

  // Regrouping moves the caret to the end; put it back where it was.
  useLayoutEffect(() => {
    if (caretAt.current === null) return;
    input.current?.setSelectionRange(caretAt.current, caretAt.current);
    caretAt.current = null;
    read();
  }, [value]);

  const sign = signs[kind];
  const symbol = currencySign(currency, locale);
  const widthAt = (scale: 1 | 2) =>
    cellsOf(value === '' ? '0' : value, scale).reduce(
      (sum, cell) => sum + glyphWidth(cell),
      (sign === '' ? 0 : 3 * scale + GAP) +
        symbol.length * (scale === 2 ? 1.5 : 1) +
        GAP,
    );
  const scale = widthAt(2) <= width ? 2 : widthAt(1) <= width ? 1 : null;

  const [start, end] = selection;
  const caret = (index: number) =>
    focused && start === end && start === index ? (
      <Caret scale={scale} />
    ) : null;

  let drawing: ReactNode;
  if (scale === null)
    // Too long for pixels: the same characters as type, which steps down in
    // size until the whole amount fits.
    drawing = (
      <span
        className={cn(
          'flex font-semibold whitespace-pre',
          figureSize(sign.length + symbol.length + value.length + 2, width),
          'leading-10',
        )}
      >
        {sign}
        {symbol}
        {symbol.length > 1 ? ' ' : ''}
        {Array.from(value, (char, index) => (
          <span key={index} className="flex">
            {caret(index)}
            <span
              className={cn(
                index >= start && index < end && focused && 'bg-selection',
              )}
            >
              {char}
            </span>
          </span>
        ))}
        {caret(value.length)}
      </span>
    );
  else {
    const cells = cellsOf(value, scale);
    drawing = (
      <span className="flex items-end gap-2">
        {sign === '' ? null : <PixelGlyphMark char={sign} scale={scale} />}
        <span
          className={cn(
            'self-start leading-[calc(var(--u)*2)]',
            scale === 2 && 'text-big',
          )}
        >
          {symbol}
        </span>
        {cells.map((cell, index) => (
          <span key={index} className="flex items-end gap-2">
            {caret(index)}
            <span
              className={cn(
                index >= start && index < end && focused && 'bg-selection',
              )}
            >
              <PixelGlyphMark char={cell.char} scale={cell.scale} />
            </span>
          </span>
        ))}
        {caret(value.length)}
        {value === '' ? (
          <span className="text-outline">
            <PixelGlyphMark char="0" scale={scale} />
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <label
      ref={box}
      className="relative flex h-24 cursor-text items-center justify-center"
    >
      <span className="sr-only">{label}</span>
      <input
        ref={input}
        name="amount"
        inputMode="decimal"
        enterKeyHint="next"
        autoComplete="off"
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => {
          const el = event.currentTarget;
          const typed = typeAmount(
            value,
            el.value,
            el.selectionStart ?? el.value.length,
          );
          caretAt.current = typed.caret;
          if (typed.text === value) {
            // Nothing to draw anew, so put the caret back by hand.
            el.value = value;
            el.setSelectionRange(typed.caret, typed.caret);
            caretAt.current = null;
          } else onChange(typed.text);
        }}
        onKeyDown={onKeyDown}
        onSelect={read}
        onFocus={() => {
          setFocused(true);
          read();
        }}
        onBlur={() => {
          setFocused(false);
        }}
        // Its own text and caret are see-through; the drawing shows them.
        className="absolute inset-0 w-full bg-transparent text-center text-transparent caret-transparent outline-none selection:bg-transparent"
      />
      <span aria-hidden="true" className="pointer-events-none max-w-full">
        {drawing}
      </span>
    </label>
  );
}
