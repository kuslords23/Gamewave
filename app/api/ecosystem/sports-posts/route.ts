import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const clean = (value: unknown, max = 500) => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
const allowedTypes = new Set(["article", "match", "live_stream", "video", "event", "sports_update"]);

async function getUserContext(request: NextRequest): Promise<{ db: SupabaseClient; user: User }> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Sign in to share content to KUS Post.");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error("KUS Post authentication is not configured.");
  const db = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user || (data.user as User & { is_anonymous?: boolean }).is_anonymous) throw new Error("Your signed-in session is invalid or expired.");
  return { db, user: data.user };
}

function safeHttpUrl(value: unknown) {
  const raw = clean(value, 1600);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch { return null; }
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "KUS Post could not receive this sports share.";
  const status = message.includes("Sign in") || message.includes("session") ? 401
    : message.includes("not configured") ? 503
    : message.includes("already shared") ? 409
    : 400;
  return NextResponse.json({ ok: false, error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  try {
    const { db, user } = await getUserContext(request);
    const body = await request.json() as Record<string, unknown>;
    const sourceContentId = clean(body.sourceContentId, 240);
    const sourceContentType = clean(body.sourceContentType, 30);
    const title = clean(body.title, 240);
    const caption = clean(body.caption, 2200);
    const summary = clean(body.summary, 1200);
    const sourceLabel = clean(body.sourceLabel || "KUS Sports", 100);
    const sourceUrl = safeHttpUrl(body.sourceUrl);
    const sport = clean(body.sport, 60).toLowerCase().replace(/[^a-z0-9-]/g, "");
    const league = clean(body.league, 120);
    const publisher = clean(body.publisher, 120);

    if (!sourceContentId || !/^[a-zA-Z0-9:_./-]+$/.test(sourceContentId)) throw new Error("A stable sports content reference is required.");
    if (!allowedTypes.has(sourceContentType)) throw new Error("This sports content type cannot be shared.");
    if (!title) throw new Error("Add a title before sharing.");
    if (!caption && !summary && !sourceUrl) throw new Error("Add a caption, summary or source link.");
    if (body.sourceUrl && !sourceUrl) throw new Error("The source link must be a valid HTTP or HTTPS URL.");

    const { data: profile, error: profileError } = await db.from("profiles")
      .select("id,name,avatar").eq("id", user.id).maybeSingle();
    if (profileError) throw new Error("Could not verify your KUS Post profile: " + profileError.message);
    const userName = clean(profile?.name || user.user_metadata?.name || user.email?.split("@")[0] || "SCN member", 100);
    const userAvatar = clean(profile?.avatar || user.user_metadata?.avatar || "👑", 600);
    const content = [caption, title].filter(Boolean).join("\n\n").slice(0, 2800);
    const hashtags = Array.from(new Set(["sports", ...(sport ? [sport] : []), ...(league ? league.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).slice(0, 2) : [])])).slice(0, 5);
    const sourceMetadata = {
      sport: sport || null,
      league: league || null,
      publisher: publisher || null,
      originalTitle: title,
      summary: summary || null,
      attribution: sourceLabel,
    };

    const existing = await db.from("feed_posts").select("id")
      .eq("user_id", user.id).eq("source_app", "kus-sports")
      .eq("source_content_id", sourceContentId).maybeSingle();
    if (existing.error) throw new Error(existing.error.message);
    if (existing.data?.id) {
      return NextResponse.json({ ok: true, duplicate: true, postId: existing.data.id, postUrl: new URL("/post/" + existing.data.id, request.url).toString() }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const { data, error } = await db.from("feed_posts").insert({
      user_id: user.id,
      user_name: userName,
      user_avatar: userAvatar,
      post_type: "text",
      title,
      content,
      description: summary || caption || title,
      hashtags,
      link_url: sourceUrl,
      link_platform: sourceUrl ? new URL(sourceUrl).hostname.replace(/^www\./, "") : "KUS Sports",
      media_url: null,
      media_mime: null,
      storage_path: null,
      cover_url: null,
      source_app: "kus-sports",
      source_content_id: sourceContentId,
      source_content_type: sourceContentType,
      source_label: sourceLabel,
      source_url: sourceUrl,
      source_metadata: sourceMetadata,
    }).select("id").single();

    if (error || !data) {
      // A second tap or simultaneous retry may race the idempotency lookup.
      const raced = await db.from("feed_posts").select("id")
        .eq("user_id", user.id).eq("source_app", "kus-sports")
        .eq("source_content_id", sourceContentId).maybeSingle();
      if (raced.data?.id) {
        return NextResponse.json({ ok: true, duplicate: true, postId: raced.data.id, postUrl: new URL("/post/" + raced.data.id, request.url).toString() }, { headers: { "Cache-Control": "private, no-store" } });
      }
      throw new Error(error?.message || "Could not publish this sports share.");
    }

    return NextResponse.json({
      ok: true, duplicate: false, postId: data.id,
      postUrl: new URL("/post/" + data.id, request.url).toString(),
    }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return errorResponse(error); }
}
