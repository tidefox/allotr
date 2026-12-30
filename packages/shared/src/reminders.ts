import { z } from 'zod';

// Reminders (ADR 0024), created by the plugin's reminder job.

const idSchema = z.string().min(1).max(64);

export const reminderKindSchema = z.enum([
  'bill_due',
  'iou_due',
  'iou_overdue',
  'weekly_review',
  'recurring_due',
]);
export type ReminderKindView = z.infer<typeof reminderKindSchema>;

export const reminderSchema = z.object({
  id: idSchema,
  kind: reminderKindSchema,
  title: z.string(),
  body: z.string(),
  /** A path inside the app that the reminder opens. */
  url: z.string(),
  createdAt: z.iso.datetime(),
  /** Null until the user marks it read. */
  readAt: z.iso.datetime().nullable(),
});
export type ReminderView = z.infer<typeof reminderSchema>;

export const reminderListSchema = z.object({
  /** Newest first, at most 50. */
  reminders: z.array(reminderSchema),
  unread: z.int(),
});
export type ReminderListView = z.infer<typeof reminderListSchema>;

export const markReadBodySchema = z.object({
  /** Every unread reminder when omitted. */
  ids: z.array(idSchema).min(1).max(100).optional(),
});
export type MarkReadBody = z.output<typeof markReadBodySchema>;
