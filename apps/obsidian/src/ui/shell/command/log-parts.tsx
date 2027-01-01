import type { AccountView, CategoryView } from '@allotr/shared';
import { useRef, useState, type ReactNode } from 'react';
import {
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
  ToggleButton,
} from 'react-aria-components';
import { CategoryIcon } from '@/components/states';
import { useCubes } from '@/components/use-cubes';
import { useFrameWidth } from '@/components/use-frame-width';
import type { Source } from '@/features/quick-entry/panel';
import { seriesNumber, type CategoryStyle } from '@/lib/category-style';
import { formatMoney } from '@/lib/format-money';
import { cn } from '@/lib/utils';
import { t } from '@/messages/t';

// The pieces of the log panel that hold no state of the entry.

const locale = 'en';

/** A cell of the panel's grids: a payee, a category, a day. */
export const pickClass =
  'flex h-hit min-w-0 items-center gap-2 bg-card px-2 text-left hover:bg-card-raised';

/** A switch: a cube that lights, and its label. */
export function PanelSwitch({
  isOn,
  onChange,
  children,
}: {
  isOn: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <ToggleButton
      isSelected={isOn}
      onChange={onChange}
      className="flex h-hit min-w-0 items-center gap-2 text-text-muted hover:text-text selected:text-text"
    >
      <span
        aria-hidden="true"
        className={cn(
          'flex size-3 shrink-0 items-center justify-center border',
          isOn ? 'border-primary' : 'border-outline',
        )}
      >
        {isOn ? <span className="size-1.5 bg-primary" /> : null}
      </span>
      <span className="truncate">{children}</span>
    </ToggleButton>
  );
}

/** A category's icon in its colour, or an empty square for one without. */
export function CategoryMark({
  id,
  styles,
}: {
  id: string;
  styles: ReadonlyMap<string, CategoryStyle>;
}) {
  const style = styles.get(id);
  if (style === undefined) return null;
  return style.icon === null ? (
    <span
      aria-hidden="true"
      className="mx-0.5 size-3 shrink-0"
      style={{ backgroundColor: `var(--${style.colour})` }}
    />
  ) : (
    <CategoryIcon name={style.icon} color={seriesNumber(style.colour)} />
  );
}

export function categoryName(
  categories: readonly CategoryView[],
  id: string,
): string {
  return categories.find((c) => c.id === id)?.name ?? '';
}

/** Where a value that was not chosen comes from, in words. */
export function sourceText(source: Source): string {
  if (source === 'usual') return t('shell.log.usualHere');
  return source === 'last' ? t('shell.log.lastUsed') : '';
}

/** Tiles shown before the rest wait behind "more". A phone shows one row. */
const TILES = 10;
/** The most tiles in a phone's row. */
const PHONE_ROW = 4;

/**
 * The accounts as tiles with their balances, one chosen. The balances are the
 * server's, as they are now; what an entry changes shows once it is logged.
 */
export function AccountTiles({
  label,
  accounts,
  value,
  source,
  disabledId,
  onChange,
  plain = false,
}: {
  label: string;
  /** The only row of accounts: a phone leaves its label out. */
  plain?: boolean;
  /** Open accounts only. */
  accounts: readonly AccountView[];
  value: string;
  source: Source;
  /** The other side of a transfer. */
  disabledId?: string | undefined;
  onChange: (id: string) => void;
}) {
  const phone = useFrameWidth() < 600;
  const grid = useRef<HTMLDivElement>(null);
  const { width } = useCubes(grid);
  const balance = (account: AccountView) =>
    formatMoney(account.balance, 'symbol', locale).replace('-', '−');
  // As many as fit with every balance whole.
  const columns = Math.min(
    PHONE_ROW,
    Math.max(
      1,
      Math.floor(
        width / Math.max(...accounts.map((a) => balance(a).length + 2)),
      ),
    ),
  );
  const tiles = phone ? columns - 1 : TILES;
  // "1 more" would take the place of that one.
  const limit = accounts.length === tiles + 1 ? tiles + 1 : tiles;
  const [all, setAll] = useState(false);
  // The chosen one is always in view, in its own place in the order.
  const first = accounts.slice(0, limit);
  const chosen = accounts.find((a) => a.id === value);
  const shown =
    all || accounts.length <= limit
      ? accounts
      : chosen === undefined || first.includes(chosen)
        ? first
        : [...first.slice(0, limit - 1), chosen];
  const why = sourceText(source);
  // A tile is as wide as the longest balance, so none is cut, and as a name
  // of up to thirteen characters. Fourteen cubes let five share a laptop's row.
  const tile = Math.max(
    14,
    ...shown.map((a) => balance(a).length + 2),
    ...shown.map((a) => Math.min(a.name.length, 13) + 2),
  );
  return (
    <RadioGroup
      value={value === '' ? null : value}
      onChange={onChange}
      orientation="horizontal"
      className="flex items-start gap-2 compact:items-center"
    >
      <Label
        className={cn(
          'flex w-20 shrink-0 flex-col compact:w-8',
          plain && 'compact:sr-only',
        )}
      >
        <span>{label}</span>
        <span className="text-text-muted compact:sr-only">{why}</span>
      </Label>
      <div
        ref={grid}
        className="grid min-w-0 flex-1 gap-px"
        style={{
          gridTemplateColumns: phone
            ? `repeat(${String(Math.min(columns, accounts.length))}, minmax(0, 1fr))`
            : `repeat(auto-fit, minmax(calc(var(--u) * ${String(tile)}), 1fr))`,
        }}
      >
        {shown.map((account) => (
          <RadioField
            key={account.id}
            value={account.id}
            isDisabled={account.id === disabledId}
            className="contents"
          >
            <RadioButton
              className={({ isSelected, isDisabled, isFocusVisible }) =>
                cn(
                  'flex h-12 min-w-0 cursor-pointer flex-col px-2',
                  isSelected
                    ? 'bg-primary text-on-primary'
                    : isDisabled
                      ? 'cursor-not-allowed bg-canvas text-text-muted'
                      : 'bg-card hover:bg-card-raised',
                  isFocusVisible &&
                    'outline-2 -outline-offset-2 outline-ring' +
                      (isSelected ? ' outline-on-primary' : ''),
                )
              }
            >
              {({ isSelected }) => (
                <>
                  <span className="truncate font-ui font-medium">
                    {account.name}
                  </span>
                  <span
                    className={cn(
                      'whitespace-nowrap',
                      !isSelected && 'text-text-muted',
                    )}
                  >
                    {balance(account)}
                  </span>
                </>
              )}
            </RadioButton>
          </RadioField>
        ))}
        {shown.length === accounts.length ? null : (
          <button
            type="button"
            className="h-12 bg-card px-2 text-text-muted hover:bg-card-raised"
            onClick={() => {
              setAll(true);
            }}
          >
            {t('shell.log.moreAccounts', {
              count: accounts.length - shown.length,
            })}
          </button>
        )}
      </div>
    </RadioGroup>
  );
}
