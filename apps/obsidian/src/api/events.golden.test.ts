import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { foldFacts } from '@allotr/core';
import {
  eventEnvelopeSchema,
  factPayloadSchemas,
  factSchemaOf,
} from '@allotr/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

// Golden event files per schema version (ADR 0035). Old events stay valid
// forever, so this file must keep folding to the same rows.

const goldenFile = z.object({
  events: z.array(eventEnvelopeSchema),
  expected: z.record(z.string(), z.unknown()),
});

const read = (schema: number) =>
  goldenFile.parse(
    JSON.parse(
      readFileSync(
        join(
          import.meta.dirname,
          `../../../../testdata/golden/events/facts-schema-${String(schema)}.json`,
        ),
        'utf8',
      ),
    ),
  );

const golden = read(1);

describe('fact events, schema 1', () => {
  it('has a payload that fits its type, for each of the four types', () => {
    const types = new Set(golden.events.map((e) => e.type));
    expect([...types].sort()).toEqual(Object.keys(factPayloadSchemas).sort());
    for (const event of golden.events) {
      const schema =
        factPayloadSchemas[event.type as keyof typeof factPayloadSchemas];
      expect(schema.safeParse(event.payload).success, event.eventId).toBe(true);
    }
  });

  it('folds to the recorded rows', () => {
    expect(foldFacts(golden.events)).toEqual(golden.expected);
  });
});

describe('fact events, schema 2: an entry with a payee', () => {
  const second = read(2);

  it('has a payload that fits its type', () => {
    for (const event of second.events) {
      const schema =
        factPayloadSchemas[event.type as keyof typeof factPayloadSchemas];
      expect(schema.safeParse(event.payload).success, event.eventId).toBe(true);
    }
  });

  it('folds to the recorded rows, beside schema 1 events', () => {
    expect(foldFacts(second.events)).toEqual(second.expected);
  });
});

describe('fact events, schema 3: a refund', () => {
  const third = read(3);

  it('marks only the refund as schema 3', () => {
    for (const event of third.events) {
      const schema =
        factPayloadSchemas[event.type as keyof typeof factPayloadSchemas];
      expect(schema.safeParse(event.payload).success, event.eventId).toBe(true);
      expect(event.schema, event.eventId).toBe(
        factSchemaOf(event.payload as object),
      );
    }
    expect(third.events.map((e) => e.schema)).toEqual([1, 3]);
  });

  it('folds to the recorded rows', () => {
    expect(foldFacts(third.events)).toEqual(third.expected);
  });
});

describe('fact events, schema 4: a spread line', () => {
  const fourth = read(4);

  it('marks only the entry with a spread line as schema 4', () => {
    for (const event of fourth.events) {
      const schema =
        factPayloadSchemas[event.type as keyof typeof factPayloadSchemas];
      expect(schema.safeParse(event.payload).success, event.eventId).toBe(true);
      expect(event.schema, event.eventId).toBe(
        factSchemaOf(event.payload as object),
      );
    }
    expect(fourth.events.map((e) => e.schema)).toEqual([1, 4]);
  });

  it('folds to the recorded rows', () => {
    expect(foldFacts(fourth.events)).toEqual(fourth.expected);
  });
});
