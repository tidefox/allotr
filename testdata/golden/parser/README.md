# Parser golden cases

Input line → expected parse (`docs/grammar.md`), replayed by
`packages/parser/src/golden.test.ts`. Names and amounts are made up. `today` is
the injected date, in the user's timezone; what else a case leaves out, and the
short form `expect` is written in, are in `packages/parser/src/testing.ts`.

`loans.json` is written ahead: lending and borrowing are only recognised so
far, and the test checks that each line is named as such.
