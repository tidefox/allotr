import type { CSSProperties } from 'react';
import { money, type Role } from '@allotr/shared';
import { formatMoney } from '@/lib/format-money';
import { roleProperties } from '@/lib/theme-mode';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';

// A small Today in a theme's resolved role colours. The roles are set as
// custom properties on this box only, so the page around it keeps its own
// theme. It is a picture: the editor says the same in words, so screen
// readers skip it and nothing in it takes focus. The amounts are made up.

const locale = typeof navigator === 'undefined' ? 'en' : navigator.language;

function amount(amountMinor: number): string {
  return formatMoney(money(amountMinor, 'EUR'), 'symbol', locale);
}

/** The roles as a style that paints this element and what is inside it. */
export function roleStyle(
  roles: Readonly<Record<Role, string>>,
): CSSProperties {
  return Object.fromEntries(roleProperties(roles));
}

export function ThemePreview({
  roles,
  testId,
}: {
  roles: Readonly<Record<Role, string>>;
  testId?: string;
}) {
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      style={roleStyle(roles)}
      className="grid gap-1 bg-chrome p-1 text-text"
    >
      <div className="bg-canvas p-2">
        <p className="text-text-muted">{t('themes.previewHero')}</p>
        <p className="text-figure text-hero-ok">{amount(4250)}</p>
        <div className="cubes my-1 flex">
          {Array.from({ length: 20 }, (_, i) => (
            <span
              key={i}
              className={cn(
                'size-2',
                i < 9 ? 'bg-hero-ok' : 'bg-outline-variant',
              )}
            />
          ))}
        </div>
        <p className="text-text-muted">{t('themes.previewMuted')}</p>
      </div>
      <div className="bg-canvas">
        <div className="flex items-center justify-between gap-3 bg-selection px-2">
          <span className="min-w-0 truncate font-ui">
            {t('themes.previewCaption')}
          </span>
          <span className="shrink-0 whitespace-nowrap text-negative">
            {amount(-1890)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 px-2">
          <span className="min-w-0 truncate font-ui">
            {t('themes.previewIncome')}
          </span>
          <span className="shrink-0 whitespace-nowrap text-positive">
            {amount(210000)}
          </span>
        </div>
      </div>
      <p className="bg-danger-container px-2 py-1 text-on-danger-container">
        {t('themes.previewOver', { amount: amount(1200) })}
      </p>
      <div className="flex flex-wrap items-center gap-2 bg-canvas p-2">
        <span className="bg-primary px-2 py-1 font-semibold text-on-primary">
          {t('themes.previewPrimary')}
        </span>
        <span className="bg-primary-hover px-2 py-1 font-semibold text-on-primary">
          {t('themes.previewHover')}
        </span>
        <span className="bg-card px-2 py-1 text-negative outline-2 outline-ring">
          {t('themes.previewDanger')}
        </span>
        <span className="bg-inverse px-2 text-on-inverse">{amount(1200)}</span>
      </div>
    </div>
  );
}
