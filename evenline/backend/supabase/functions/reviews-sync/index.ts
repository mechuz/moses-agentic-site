// reviews-sync — Scheduled hourly: Google reviews into the inbox, drafts and low-star alerts. See handler.ts.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
