// calendar-sync — Scheduled every 10 minutes: busy times from connected calendars. See handler.ts.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
