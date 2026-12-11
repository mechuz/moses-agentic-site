// tour-ics — Single-tour .ics file for the prospect's confirmation text (signed, expiring link). See handler.ts.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
