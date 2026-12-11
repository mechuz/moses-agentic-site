// calendar-oauth — Connect a tour host's calendar or the building's Business Profile (start / callback). See handler.ts.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
