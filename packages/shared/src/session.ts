import { z } from 'zod';

// Who the ledger belongs to, as the API answers it.

export const sessionUserSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

export const sessionSchema = z.object({ user: sessionUserSchema });
export type SessionView = z.infer<typeof sessionSchema>;
