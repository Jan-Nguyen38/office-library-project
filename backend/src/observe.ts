import { createObserveModule } from '@nestjs/observe';

// @nestjs/observe (APM). Only the instrumentation hook is wired, in main.ts. The agent that records and
// sends telemetry runs only when ObserveModule.forRoot() is in AppModule's imports, which it is not:
// importing it would start sending data to an external service (OBSERVE_APP_KEY / OBSERVE_APP_SECRET),
// so that is a deliberate decision to take, not a clean-up. See TECH_DEBT.md.
export const { ObserveModule, ObserveInstrument } = createObserveModule();
