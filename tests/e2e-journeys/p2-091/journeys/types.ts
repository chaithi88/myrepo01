import type { DbClient } from '../../../../services/cloud-api/src/db/client.js';
import type { StepDef } from '../lib/runner.ts';
export interface JourneyCtx { db: DbClient; outDir?: string; page?: import('playwright').Page; teacherBase?: string }
export interface JourneyModule { id: string; title: string; steps: (ctx: JourneyCtx) => StepDef[]; /** needs Teacher web + Playwright page */ browser?: boolean }
