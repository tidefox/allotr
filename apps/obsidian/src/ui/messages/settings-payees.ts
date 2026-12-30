// Messages for the payees list on the Settings categories tab. Spread into
// `en` as `settingsPayees`.
export const settingsPayees = {
  title: 'payees',
  none: 'No payees',
  noneHint:
    'A payee is optional. One typed on an expense or income appears here.',
  archived: 'archived',
  actionsOf: 'Actions for {name}',
  menu: {
    rename: 'Rename',
    categories: 'Default categories',
    merge: 'Merge',
    archive: 'Archive',
    restore: 'Restore',
    delete: 'Delete',
  },
  sheet: {
    rename: 'Rename {name}',
    categories: 'Default categories for {name}',
    merge: 'Merge {name}',
    delete: 'Delete {name}',
  },
  name: 'Name',
  nameMissing: 'Give the payee a name.',
  expenseCategory: 'For expenses',
  incomeCategory: 'For income',
  noDefault: 'No default',
  mergeInto: 'Merge into',
  mergeHint:
    'Entries of {name} will show the payee you choose. This cannot be taken back.',
  choose: 'Choose a payee',
  deleteHint: 'No entry names this payee. Deleting it cannot be taken back.',
} as const;
