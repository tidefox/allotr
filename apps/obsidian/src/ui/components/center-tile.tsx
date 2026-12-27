import type { ReactNode } from 'react';
import { Frame } from '@/components/layout';
import { t } from '@/messages/t';

/**
 * The router's error and not-found pages: a single tile centred on `canvas`, with the product
 * name on its title bar. The frame is still the container the responsive
 * variants query.
 */
export function CenterTile({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <Frame className="grid min-h-dvh place-items-center p-4">
      <main
        id="content"
        className="flex w-full max-w-[calc(var(--u)*52)] min-w-0 flex-col bg-canvas"
      >
        <header className="flex h-bar min-w-0 items-center gap-2 px-pad">
          <h1 className="min-w-0 truncate font-semibold">{title}</h1>
          <span className="ml-auto shrink-0 text-text-muted">
            {t('app.name')}
          </span>
        </header>
        <div className="flex flex-col gap-2 px-pad pb-2">
          {intro === undefined ? null : (
            <p className="font-ui text-text-muted">{intro}</p>
          )}
          {children}
        </div>
      </main>
    </Frame>
  );
}
