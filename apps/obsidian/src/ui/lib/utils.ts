import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The text scale and the named sizes in styles.css extend or replace
// Tailwind's. tailwind-merge must know them, or it reads `text-big` as a
// colour and drops it when a colour such as `text-text-muted` follows, and
// keeps both of `px-pad px-0`.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ['base', 'big', 'figure'],
      spacing: [
        'row',
        'hit',
        'field',
        'bar',
        'strip',
        'cmd',
        'status',
        'tab',
        'topbar',
        'pad',
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
