import { OpenAPIHono } from '@hono/zod-openapi';
import { HTTPException } from 'hono/http-exception';
import manifest from '../../../package.json' with { type: 'json' };
import { isDomainError, setClientProvider } from '@allotr/store';
import type { AppDeps, AppEnv } from './env.ts';
import { domainProblem, problem, type ProblemStatus } from './problem.ts';
import { registerLedgerAccountRoutes } from './routes/accounts.ts';
import { registerAppearanceRoutes } from './routes/appearance.ts';
import { registerBillRoutes } from './routes/bills.ts';
import { registerBudgetRoutes } from './routes/budgets.ts';
import { registerIouRoutes } from './routes/ious.ts';
import { registerCategoryRoutes } from './routes/categories.ts';
import { registerPayeeRoutes } from './routes/payees.ts';
import { registerCycleRoutes } from './routes/cycles.ts';
import { registerRecurringRoutes } from './routes/recurring.ts';
import { registerReminderRoutes } from './routes/reminders.ts';
import { registerReportRoutes } from './routes/reports.ts';
import { registerExportRoutes } from './routes/export.ts';
import { registerImportRoutes } from './routes/import.ts';
import { registerParseRoutes } from './routes/parse.ts';
import { registerPlanRoutes } from './routes/plan.ts';
import { registerGoalRoutes } from './routes/goals.ts';
import { registerPoolRoutes } from './routes/pools.ts';
import { registerRateRoutes } from './routes/rates.ts';
import { registerSessionRoutes } from './routes/session.ts';
import { registerSetupRoutes } from './routes/setup.ts';
import { registerStatementRoutes } from './routes/statements.ts';
import { registerRefundRoutes } from './routes/refunds.ts';
import { registerTagRoutes } from './routes/tags.ts';
import { registerTodayRoutes } from './routes/today.ts';
import { registerTransactionRoutes } from './routes/transactions.ts';
import { registerWithdrawalLinkRoutes } from './routes/withdrawal-links.ts';

export type { AppDeps } from './env.ts';

// Every request comes from the plugin's own UI.
setClientProvider(() => 'web');

export function createApp(deps: AppDeps): OpenAPIHono<AppEnv> {
  const { logger } = deps;
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      return problem(c, 400, {
        detail: 'The request is invalid.',
        errors: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    },
  });

  registerSessionRoutes(app, deps);
  registerLedgerAccountRoutes(app, deps);
  registerPoolRoutes(app, deps);
  registerGoalRoutes(app, deps);
  registerBudgetRoutes(app, deps);
  registerIouRoutes(app, deps);
  registerPlanRoutes(app, deps);
  registerCategoryRoutes(app, deps);
  registerPayeeRoutes(app, deps);
  registerTagRoutes(app, deps);
  registerTransactionRoutes(app, deps);
  registerWithdrawalLinkRoutes(app, deps);
  registerRefundRoutes(app, deps);
  registerParseRoutes(app, deps);
  registerTodayRoutes(app, deps);
  registerCycleRoutes(app, deps);
  registerReportRoutes(app, deps);
  registerReminderRoutes(app, deps);
  registerAppearanceRoutes(app, deps);
  registerSetupRoutes(app, deps);
  registerRateRoutes(app, deps);
  registerBillRoutes(app, deps);
  registerRecurringRoutes(app, deps);
  registerImportRoutes(app, deps);
  registerStatementRoutes(app, deps);
  registerExportRoutes(app, deps);

  app.doc31('/openapi.json', {
    openapi: '3.1.0',
    info: {
      title: 'Allotr API',
      version: manifest.version,
      description:
        'Answered in-process by the Obsidian plugin; nothing listens on a network.',
    },
  });

  app.notFound((c) => problem(c, 404));

  app.onError((error, c) => {
    if (isDomainError(error)) {
      if (error.code === 'ledger.missing_system_account') {
        logger.error({ err: error, path: c.req.path }, 'ledger error');
      }
      return domainProblem(c, error);
    }
    if (error instanceof HTTPException && error.status < 500) {
      return problem(c, error.status as ProblemStatus);
    }
    logger.error({ err: error, path: c.req.path }, 'unhandled error');
    return problem(c, 500);
  });

  return app;
}
