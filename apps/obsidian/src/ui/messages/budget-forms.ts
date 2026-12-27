// What the Budget screen's sheets share (docs/ui.md §6). Spread into `en`.
export const budgetForms = {
  cancel: 'Cancel',
  close: 'Close',
  saving: 'Saving…',
  loading: 'Loading…',
  more: 'more',
  today: 'today',
  onADate: 'on a date…',
  typedDate: '{label}: date',
  datePlaceholder: 'YYYY-MM-DD',
  amountError: 'Enter an amount above zero, like {example}.',
  amountOrZero: 'Enter an amount like {example}, or 0.',
  dateError: 'Use the form YYYY-MM-DD.',
  dates: {
    none: 'no date',
    today: 'today',
    yesterday: 'yesterday',
    week: 'in a week',
    fortnight: 'in two weeks',
    month: 'in a month',
    months3: 'in 3 months',
    months6: 'in 6 months',
    months12: 'in a year',
  },
} as const;

// Moving money into a goal or between pools.
export const budgetMove = {
  addTitle: 'Add to {name}',
  moveTitle: 'Move money',
  amount: 'Amount in {currency}',
  received: 'Arrives as {currency}',
  from: 'From',
  to: 'To',
  pick: 'Pick an account',
  date: 'Date',
  save: 'Move',
  noAccount: 'Moving money needs two accounts.',
  errors: {
    same: 'Pick two different accounts.',
    from: 'Pick where the money comes from.',
    to: 'Pick where the money goes.',
  },
} as const;
