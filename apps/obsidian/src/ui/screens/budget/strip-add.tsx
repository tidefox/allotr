import { Button as AriaButton } from 'react-aria-components';
import { stripButtonClass } from '@/components/buttons';
import { IconAddLine } from '@/generated/icons';
import { StripControls } from '@/shell/strip-controls';

/** `+ goal`, `+ pool`: a tab's own button in the title strip. */
export function StripAdd({
  label,
  text,
  onPress,
}: {
  label: string;
  /** What is added; a phone shows the plus only. */
  text: string;
  onPress: () => void;
}) {
  return (
    <StripControls>
      <AriaButton
        className={stripButtonClass}
        aria-label={label}
        onPress={onPress}
      >
        <IconAddLine className="size-4 shrink-0" />
        <span className="compact:hidden">{text}</span>
      </AriaButton>
    </StripControls>
  );
}
