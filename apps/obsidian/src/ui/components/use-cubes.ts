import { useLayoutEffect, useState, type RefObject } from 'react';
import { useDevicePref } from '@/lib/device-prefs';

const PX = /^(\d+(?:\.\d+)?)px$/;

/** One cube in CSS px where `el` is. `--u` is registered, so it reads in px. */
export function cubeSize(el: Element): number {
  const px = PX.exec(getComputedStyle(el).getPropertyValue('--u').trim());
  return px === null ? 8 : Number(px[1]);
}

export type Cubes = Readonly<{
  /** Whole cubes across and down; 0 until the element is measured. */
  width: number;
  height: number;
  /** One cube in CSS px. */
  size: number;
}>;

/**
 * The room an element has, in whole cubes: for marks that CSS cannot size,
 * such as a chart or a figure that must fit.
 */
export function useCubes(ref: RefObject<Element | null>): Cubes {
  const [cubes, setCubes] = useState<Cubes>({ width: 0, height: 0, size: 8 });
  // A new cube size changes the count, though not always the element's box.
  const [cube] = useDevicePref('cube');
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const read = () => {
      const size = cubeSize(el);
      const width = Math.floor(el.clientWidth / size);
      const height = Math.floor(el.clientHeight / size);
      setCubes((before) =>
        before.width === width &&
        before.height === height &&
        before.size === size
          ? before
          : { width, height, size },
      );
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [ref, cube]);
  return cubes;
}
