// reviews-reply — Post an approved reply to a Google review (owner, admin or director). See handler.ts.
import { handle } from "./handler.ts";

Deno.serve((req) => handle(req));
