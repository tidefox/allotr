# packages/

The ledger invariants are in
[docs/domain.md](../docs/domain.md#invariants). No setting or feature relaxes
them. If a change seems to need that, stop and propose an ADR.

## Money

- An amount is an integer in the currency's ISO 4217 minor unit, together with
  its currency code. Parse and format it only with the money utilities in
  `shared`.
- Convert currencies once, when showing or reporting, rounding half to even.
  Never store a converted amount.
- Test with currencies that have 0, 2 and 3 minor digits.

## Ledger

- Undo is a reversal. An edit is a reversal plus a new entry.
- Balances, cycles and reports are computed from the ledger, the settings and a
  given "now". Do not store a figure that could disagree with the ledger.
- A back-dated entry changes past figures through the same functions, with no
  special case.
- Scope every query on user-owned rows by `user_id`, though there is one user.

## Policies

- A choice of behaviour is a strategy in `core`, with the maintainer's choice
  as the default (see [Policies](../docs/domain.md#policies)).
- Property-test that the invariants hold under each strategy.

## Boundaries

- `core` and `parser` do no I/O and read no clock or randomness.
- `store` uses no `node:` import and no database driver.
- Domain errors are typed and carry a stable code, which the API maps to
  RFC 9457 problem details.
