---
name: TriggerEvaluationService extraction
description: Trigger state (Maps) and evaluation logic extracted from routes.ts to a dedicated testable service file.
---

All trigger evaluation logic was extracted from `server/routes.ts` into `server/services/TriggerEvaluationService.ts`.

**What lives there now:** `triggerCooldowns`, `triggerConditionMet`, `activeAlerts`, `evaluationQueues` Maps; `COOLDOWN_DURATION` / `MAP_CLEANUP_INTERVAL` constants; hourly cleanup interval; `initializeTriggerState()` (rebuilds Maps from DB on startup); `evaluateTriggersAsync()` (public queue-based API); `clearTriggerState()` (test helper).

**Why:** routes.ts was 4000 lines and the trigger logic was buried and untestable. Extracting it makes unit-testing possible without Express.

**How to apply:** routes.ts imports `{ evaluateTriggersAsync, initializeTriggerState, evaluationQueues }` from this service. The server startup calls `setImmediate(() => { initializeTriggerState(); })` via `registerRoutes`.
