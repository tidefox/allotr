import type { StatementUndo } from '@allotr/shared';
import { t } from '@/messages/t';

/** What an undo took back, and what it left alone. */
export function UndoResult({ result }: { result: StatementUndo }) {
  return (
    <p role="status" className="font-ui">
      {t('statements.undone', { count: result.undone })}
      {result.kept === 0
        ? null
        : ` ${t('statements.kept', { count: result.kept })}`}
      {result.undone === 0 ? null : ` ${t('statements.again')}`}
    </p>
  );
}
