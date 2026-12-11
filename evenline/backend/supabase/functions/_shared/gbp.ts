// Google Business Profile reviews (SPEC 6.4.7, note 8): read every review into the inbox, draft a careful reply
// for 1-3 stars and alert the administrator once, and post a reply only after an owner, admin or director approved
// it (the database refuses an unapproved Google reply too). Nothing here can hide or delete a review.
import { audit } from "./audit.ts";
import type { Db } from "./db.ts";
import type { Logger } from "./log.ts";
import {
  consoleUrl,
  type Ctx,
  pushToMembers,
  sendEmailLogged,
  sendSmsLogged,
} from "./notify-core.ts";
import { draftReply, MAX_REPLY_BYTES, replyBytes } from "./review-reply.ts";
import type { Facility } from "./types.ts";

export const GBP_BASE = "https://mybusiness.googleapis.com/v4";
export const STARS: Record<string, number> = {
  ONE: 1,
  TWO: 2,
  THREE: 3,
  FOUR: 4,
  FIVE: 5,
};

export interface GbpReview {
  reviewId: string;
  name?: string;
  reviewer?: { displayName?: string; isAnonymous?: boolean };
  starRating?: string;
  comment?: string;
  createTime: string;
  updateTime: string;
  reviewReply?: { comment?: string; updateTime?: string };
}

export class GbpError extends Error {
  constructor(public status: number, public reason: string) {
    super(reason);
  }
}

const locPath = (account: string, location: string) =>
  `${GBP_BASE}/accounts/${encodeURIComponent(account)}/locations/${
    encodeURIComponent(location)
  }`;

/**
 * Reviews newest-updated first, page by page (nextPageToken), until one is older than `since` (the last sync) or
 * the pages run out. At most maxPages pages of 50.
 */
export async function listReviews(
  token: string,
  account: string,
  location: string,
  since?: Date | null,
  maxPages = 20,
): Promise<GbpReview[]> {
  const out: GbpReview[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const q = new URLSearchParams({
      pageSize: "50",
      orderBy: "updateTime desc",
    });
    if (pageToken) q.set("pageToken", pageToken);
    const res = await globalThis.fetch(
      `${locPath(account, location)}/reviews?${
        q.toString().replace(/\+/g, "%20")
      }`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) throw new GbpError(res.status, `reviews list ${res.status}`);
    const j = await res.json() as {
      reviews?: GbpReview[];
      nextPageToken?: string;
    };
    let older = false;
    for (const r of j.reviews ?? []) {
      if (since && Date.parse(r.updateTime) < since.getTime()) {
        older = true;
        break;
      }
      out.push(r);
    }
    if (older || !j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

/** PUT .../reviews/{id}/reply with { comment }; refuses more than 4096 bytes before calling Google. */
export async function putReply(
  token: string,
  account: string,
  location: string,
  reviewId: string,
  comment: string,
): Promise<
  {
    comment?: string;
    updateTime?: string;
    moderation?: string | null;
    violation?: string | null;
  }
> {
  if (replyBytes(comment) > MAX_REPLY_BYTES) {
    throw new GbpError(413, "reply is longer than 4096 bytes");
  }
  const res = await globalThis.fetch(
    `${locPath(account, location)}/reviews/${
      encodeURIComponent(reviewId)
    }/reply`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ comment }),
    },
  );
  if (!res.ok) throw new GbpError(res.status, `reply ${res.status}`);
  const j = await res.json() as Record<string, unknown>;
  const state = String(
    (j.reviewReplyState ??
      (j.moderation as Record<string, unknown> | undefined)?.state ??
      "") as string,
  ).toLowerCase();
  const moderation =
    ["pending", "rejected", "approved"].find((s) => state.includes(s)) ?? null;
  const violation = typeof j.policyViolation === "string"
    ? j.policyViolation.slice(0, 500)
    : null;
  return {
    comment: j.comment as string | undefined,
    updateTime: j.updateTime as string | undefined,
    moderation,
    violation,
  };
}

/** "es" when the review reads as Spanish, else "en" (drafts are written in the review's language). */
export function guessLang(text: string | null | undefined): "en" | "es" {
  const t = String(text ?? "").toLowerCase();
  const es = (t.match(
    /\b(el|la|los|las|que|muy|con|para|por|pero|gracias|personal|atenci[oó]n|servicio|mi|mam[aá]|no|es|est[aá])\b/g,
  ) ?? []).length;
  const en = (t.match(
    /\b(the|and|was|very|with|for|but|thank|staff|my|is|are|they)\b/g,
  ) ?? []).length;
  return es >= 2 && es > en ? "es" : "en";
}

export function reviewAlertText(
  f: Pick<Facility, "name">,
  stars: number,
  link: string,
): string {
  return `${f.name}: new ${stars}-star Google review. A draft reply is waiting for approval: ${link}`;
}

/**
 * Store what Google has. New 1-3 star reviews with no reply get a draft (pending_approval) and one alert to the
 * administrator (SMS + email + push, purpose review_alert, claimed through alerted_at).
 */
export async function upsertReviews(
  ctx: Ctx,
  f: Facility,
  reviews: GbpReview[],
  admin = "administrator",
): Promise<{ inserted: number; updated: number; alerted: number }> {
  const out = { inserted: 0, updated: 0, alerted: 0 };
  for (const g of reviews) {
    const stars = STARS[String(g.starRating ?? "").toUpperCase()];
    if (!stars || !g.reviewId) continue;
    const body = g.comment ? g.comment.slice(0, 5000) : null;
    const author = g.reviewer?.isAnonymous
      ? "A Google user"
      : (g.reviewer?.displayName ?? "").slice(0, 120) || null;
    const lang = guessLang(body);
    const ex = await ctx.db.from("reviews").select(
      "id, rating, body, reply, reply_status, google_update_time, alerted_at",
    )
      .eq("facility_id", f.id).eq("source", "google").eq(
        "external_id",
        g.reviewId,
      ).maybeSingle();
    if (ex.error) throw new GbpError(500, "reviews read failed");
    const replied = g.reviewReply?.comment
      ? {
        reply: g.reviewReply.comment,
        reply_status: "posted",
        replied_at: g.reviewReply.updateTime ?? g.updateTime,
      }
      : null;
    if (!ex.data) {
      const row: Record<string, unknown> = {
        facility_id: f.id,
        source: "google",
        external_id: g.reviewId,
        rating: stars,
        author,
        body,
        at: g.createTime,
        google_update_time: g.updateTime,
        lang,
        ...(replied ?? {}),
      };
      const low = stars <= 3 && !replied;
      if (low) {
        row.ai_draft = draftReply({ rating: stars, lang }, f, admin);
        row.reply_status = "pending_approval";
      } else if (!replied) {
        row.ai_draft = draftReply({ rating: stars, lang }, f, admin);
        row.reply_status = "drafted";
      }
      const ins = await ctx.db.from("reviews").insert(row).select("id")
        .single();
      if (ins.error) throw new GbpError(500, "review insert failed");
      out.inserted++;
      if (low && await alertReview(ctx, f, ins.data.id as string, stars)) {
        out.alerted++;
      }
    } else {
      const cur = ex.data as {
        id: string;
        reply: string | null;
        reply_status: string;
        google_update_time: string | null;
      };
      const patch: Record<string, unknown> = {
        rating: stars,
        body,
        author,
        google_update_time: g.updateTime,
      };
      if (
        replied &&
        (cur.reply !== replied.reply || cur.reply_status !== "posted")
      ) Object.assign(patch, replied);
      const up = await ctx.db.from("reviews").update(patch).eq("id", cur.id);
      if (up.error) throw new GbpError(500, "review update failed");
      out.updated++;
    }
  }
  return out;
}

async function alertReview(
  ctx: Ctx,
  f: Facility,
  reviewId: string,
  stars: number,
): Promise<boolean> {
  const claimed = await ctx.db.from("reviews").update({
    alerted_at: new Date().toISOString(),
  }).eq("id", reviewId).is("alerted_at", null).select("id");
  if (claimed.error || !(claimed.data as unknown[] | null)?.length) {
    return false;
  }
  const text = reviewAlertText(f, stars, consoleUrl(f, "reputation"));
  const admin = f.settings.oncall?.administrator;
  const related = { entity: "reviews", id: reviewId };
  await Promise.allSettled([
    admin?.phone
      ? sendSmsLogged(ctx, {
        facility: f,
        to: admin.phone,
        body: text,
        purpose: "review_alert",
        related,
      })
      : Promise.resolve("failed"),
    admin?.email
      ? sendEmailLogged(ctx, {
        facility: f,
        to: admin.email,
        toName: admin.name,
        subject: `New ${stars}-star Google review`,
        text,
        purpose: "review_alert",
        related,
      })
      : Promise.resolve("failed"),
    pushToMembers(
      ctx,
      f,
      (m) => m.role === "owner" || m.role === "admin" || m.role === "director",
      "new_cases",
      {
        title: `New ${stars}-star Google review`,
        body: "A draft reply is waiting for approval.",
        data: { kind: "review_alert", review_id: reviewId },
      },
      "review_alert",
      related,
    ),
  ]);
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "review_alert",
    entity: "reviews",
    entity_id: reviewId,
    detail: { stars },
  }, ctx.log);
  return true;
}

/** The facility's active Business Profile connection, if any. */
export async function businessConnection(
  db: Db,
  facilityId: string,
): Promise<
  | { id: string; provider: "google_business"; last_synced_at: string | null }
  | null
> {
  const r = await db.from("oauth_connections").select(
    "id, provider, last_synced_at",
  ).eq("facility_id", facilityId).eq("provider", "google_business")
    .eq("status", "active").maybeSingle();
  return (r.data as {
    id: string;
    provider: "google_business";
    last_synced_at: string | null;
  } | null) ?? null;
}

export function logGbpError(
  log: Logger,
  where: string,
  e: unknown,
  extra: Record<string, unknown> = {},
) {
  log.warn(where, {
    ...extra,
    reason: e instanceof GbpError
      ? e.reason
      : e instanceof Error
      ? e.message.slice(0, 120)
      : "error",
  });
}
