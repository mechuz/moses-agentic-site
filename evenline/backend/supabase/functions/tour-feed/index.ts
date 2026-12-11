// tour-feed — Calendar subscription feed of tours (GET /tour-feed/{token}.ics or ?token=). See handler.ts.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
