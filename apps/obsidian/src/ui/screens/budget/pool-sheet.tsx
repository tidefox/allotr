import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { CategoryColour, CategoryIcon, PoolView } from '@allotr/shared';
import { TextField } from '@/components/form-fields';
import { Sheet } from '@/components/sheet';
import { ColourField, IconField } from '@/components/style-fields';
import { ApiError } from '@/lib/api';
import { createPool, poolQueryKeys, updatePool } from '@/lib/budgets';
import { errorMessage } from '@/lib/problem';
import { t } from '@/messages/t';
import { More, SegmentField, SheetForm } from './form-parts.tsx';

type Kind = PoolView['kind'];

/**
 * Adds a pool, or edits one: its name and, for a new one, whether it is
 * spending or savings (fixed afterwards); the icon and colour behind `more`.
 * The server trims the name and refuses a duplicate (`pool_name_taken`).
 */
export function PoolSheet({
  pool,
  onClose,
}: {
  /** Omit to create a pool. */
  pool?: Pick<PoolView, 'id' | 'name' | 'colour' | 'icon'>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(pool?.name ?? '');
  const [kind, setKind] = useState<Kind>('spending');
  const [colour, setColour] = useState<CategoryColour | null>(
    pool?.colour ?? null,
  );
  const [icon, setIcon] = useState<CategoryIcon | null>(pool?.icon ?? null);
  const [more, setMore] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const save = useMutation({
    mutationFn: (trimmed: string) =>
      pool === undefined
        ? createPool({
            name: trimmed,
            kind,
            ...(colour === null ? {} : { colour }),
            ...(icon === null ? {} : { icon }),
          })
        : updatePool(pool.id, { name: trimmed, colour, icon }),
    onSuccess: async () => {
      await Promise.all(
        poolQueryKeys.map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.problem.code === 'pool_name_taken')
        setProblem(t('budgetPools.form.nameTaken'));
    },
  });

  return (
    <Sheet
      isOpen
      onOpenChange={(open) => {
        if (!open && !save.isPending) onClose();
      }}
      title={
        pool === undefined
          ? t('budgetPools.form.newTitle')
          : t('budgetPools.form.editTitle', { name: pool.name })
      }
      closeLabel={t('budgetForms.close')}
    >
      <SheetForm
        onSubmit={() => {
          const trimmed = name.trim();
          if (trimmed === '') {
            setProblem(t('budgetPools.form.nameRequired'));
            return;
          }
          setProblem(undefined);
          save.mutate(trimmed);
        }}
        onClose={onClose}
        pending={save.isPending}
        error={
          save.isError && problem === undefined
            ? errorMessage(save.error)
            : null
        }
        submitLabel={
          pool === undefined
            ? t('budgetPools.form.create')
            : t('budgetPools.form.save')
        }
      >
        <TextField
          label={t('budgetPools.form.name')}
          value={name}
          autoFocus
          onChange={(value) => {
            setName(value);
            setProblem(undefined);
            if (save.isError) save.reset();
          }}
          error={problem}
        />
        {pool === undefined ? (
          <SegmentField
            label={t('budgetPools.form.kind')}
            value={kind}
            options={(['spending', 'savings'] as const).map((id) => ({
              id,
              label: t(`budgetPools.form.kinds.${id}`),
            }))}
            hint={t(`budgetPools.form.kindHints.${kind}`)}
            onChange={setKind}
          />
        ) : null}
        <More
          open={more}
          onToggle={() => {
            setMore(!more);
          }}
          summary={[
            colour === null && icon === null
              ? t('budgetPools.form.look.auto')
              : t('budgetPools.form.look.own'),
          ]}
        >
          <ColourField value={colour} onChange={setColour} />
          <IconField value={icon} colour={colour} onChange={setIcon} />
        </More>
      </SheetForm>
    </Sheet>
  );
}
