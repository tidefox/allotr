import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { TagView } from '@allotr/shared';
import { Button } from '@/components/buttons';
import { Tile } from '@/components/layout';
import { Row } from '@/components/row';
import { EmptyState } from '@/components/states';
import { IconAddLine } from '@/generated/icons';
import { tagsQuery } from '@/lib/ledger';
import { createTag, invalidate, renameTag, tagQueryKeys } from '@/lib/settings';
import { t } from '@/messages/t';
import { TextField } from '@/screens/transactions/detail/fields.tsx';
import { parseTagName } from './policies-model.ts';
import { EditSheet, Failed, Note, useSheet } from './setting-parts.tsx';

const tagColumns = [{ width: 'minmax(0,1fr)' }, { width: 'auto' }] as const;

/** The tags, beside the categories and the policies. */
export function TagsTile() {
  const tags = useQuery(tagsQuery);
  // `null` closed, `'new'` adding, or the tag being renamed.
  const [editing, open, close] = useSheet<TagView | 'new'>();
  return (
    <Tile
      title={t('settingsPolicies.tags.title')}
      subtitle={t('settingsPolicies.tags.subtitle')}
      bodyClassName="px-0"
      actions={
        <Button
          icon={IconAddLine}
          onPress={() => {
            open('new');
          }}
        >
          {t('settingsPolicies.tags.add')}
        </Button>
      }
    >
      {tags.isError ? (
        <Failed
          retry={() => {
            void tags.refetch();
          }}
        />
      ) : tags.data === undefined ? (
        <p role="status" className="px-pad py-2 text-text-muted">
          {t('settingsMoney.common.loading')}
        </p>
      ) : tags.data.tags.length === 0 ? (
        <EmptyState
          title={t('settingsPolicies.tags.none')}
          hint={t('settingsPolicies.tags.noneHint')}
        />
      ) : (
        <>
          <div role="list" aria-label={t('settingsPolicies.tags.listLabel')}>
            {tags.data.tags.map((tag) => (
              <div key={tag.id} role="listitem">
                <Row
                  columns={tagColumns}
                  cells={[
                    <span key="n" className="font-ui" title={tag.name}>
                      {tag.name}
                    </span>,
                    <Button
                      key="r"
                      kind="bare"
                      className="pr-0"
                      aria-label={t('settingsPolicies.tags.renameLabel', {
                        name: tag.name,
                      })}
                      onPress={() => {
                        open(tag);
                      }}
                    >
                      {t('settingsPolicies.tags.rename')}
                    </Button>,
                  ]}
                />
              </div>
            ))}
          </div>
          <Note>{t('settingsPolicies.tags.deleteNote')}</Note>
        </>
      )}
      {editing === null ? null : (
        <TagSheet tag={editing === 'new' ? null : editing} onClose={close} />
      )}
    </Tile>
  );
}

function TagSheet({
  tag,
  onClose,
}: {
  tag: TagView | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(tag?.name ?? '');
  const [bad, setBad] = useState(false);
  const save = useMutation({
    mutationFn: (value: string) =>
      tag === null ? createTag(value) : renameTag(tag.id, value),
    onSuccess: async () => {
      await invalidate(queryClient, tagQueryKeys);
      onClose();
    },
  });
  return (
    <EditSheet
      title={
        tag === null
          ? t('settingsPolicies.tags.addTitle')
          : t('settingsPolicies.tags.renameTitle', { name: tag.name })
      }
      submitLabel={
        tag === null
          ? t('settingsPolicies.tags.submitAdd')
          : t('settingsMoney.common.save')
      }
      onClose={onClose}
      pending={save.isPending}
      error={save.error}
      onSubmit={() => {
        const value = parseTagName(name);
        if (value === null) {
          setBad(true);
          return;
        }
        setBad(false);
        if (tag !== null && value === tag.name) {
          onClose();
          return;
        }
        save.mutate(value);
      }}
    >
      <TextField
        label={t('settingsPolicies.tags.name')}
        value={name}
        error={bad ? t('settingsPolicies.tags.nameInvalid') : undefined}
        onChange={(value) => {
          setName(value);
          setBad(false);
          if (save.isError) save.reset();
        }}
        autoFocus
      />
    </EditSheet>
  );
}
