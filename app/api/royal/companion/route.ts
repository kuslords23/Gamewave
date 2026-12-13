import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 1_000_000;
const HISTORY_LIMIT = 12;

export async function GET(request: NextRequest) {
  const auth = request.headers.get('x-supabase-auth') || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!auth) return NextResponse.json({ error: 'Sign in to view KUS residents.' }, { status: 401 });
  const origin = (process.env.KUS_AI_ORIGIN || 'https://ai.kus-app.com').replace(/\/$/, '');
  try {
    const upstream = await fetch(origin + '/api/royal/residents', {
      headers: { 'x-supabase-auth': auth, accept: 'application/json' },
      cache: 'no-store',
      signal: request.signal,
    });
    const payload = await upstream.json().catch(() => ({}));
    return NextResponse.json(payload, { status: upstream.status, headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown upstream error.';
    console.error('[Gamewave Royal] Resident directory request failed:', detail);
    return NextResponse.json({ error: 'The resident directory request failed.', detail }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const auth = request.headers.get('x-supabase-auth') || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!auth) return NextResponse.json({ error: 'Sign in to speak with Royal.' }, { status: 401 });

  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_BODY_BYTES) return NextResponse.json({ error: 'Request body is too large.' }, { status: 413 });

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return NextResponse.json({ error: 'A prompt is required.' }, { status: 400 });
  if (prompt.length > 30_000) return NextResponse.json({ error: 'Prompt is too large.' }, { status: 413 });

  const history = Array.isArray(body?.history) ? body.history.slice(-HISTORY_LIMIT).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const row = item as { role?: unknown; content?: unknown };
    if ((row.role !== 'user' && row.role !== 'assistant') || typeof row.content !== 'string') return [];
    return [{ role: row.role, content: row.content.slice(0, 12_000) }];
  }) : [];

  const origin = (process.env.KUS_AI_ORIGIN || 'https://ai.kus-app.com').replace(/\/$/, '');
  const conversationId = typeof body?.conversationId === 'string' ? body.conversationId.slice(0, 120) : 'scn-post';
  const requested = body?.royalPreferences && typeof body.royalPreferences === 'object' ? body.royalPreferences as Record<string, unknown> : {};
  const royalPreferences = {
    activityInsights: requested.activityInsights === true,
    contentInteractions: requested.contentInteractions === true,
    discoveryActivity: requested.discoveryActivity === true,
    creatorActivity: requested.creatorActivity === true,
    allowDrafts: requested.allowDrafts !== false,
    allowContentManagement: requested.allowContentManagement === true,
  };

  const residentId = typeof body?.residentId === 'string' ? body.residentId : '';
  const residentDispatch = residentId.length > 0;
  const forwarded = residentDispatch ? {
    applicationId: 'gamewave',
    residentId,
    conversationId,
    prompt,
    history,
    taskContext: JSON.stringify({
      application: 'Gamewave / SCN Post',
      royalPreferences,
      rule: 'Use only app activity signals explicitly supplied by the app and covered by enabled permissions. Never inspect private message contents, credentials, payment details or sensitive account data.',
    }),
    memorySharingEnabled: false,
  } : {
    companionId: 'hub',
    conversationId,
    prompt: [
      'The user is inside SCN Post, the dedicated social companion in the Sport-Clan-Nexus ecosystem.',
      'Help with social publishing, community discovery, creator workflows, profiles, short-form video, conversations and understanding SCN activity.',
      'SCN Post shares the Hub identity, feed, social graph and KUS Core memory. Do not invent app records, audience metrics, content, or completed actions.',
      'Publishing, account changes and other consequential actions must use the existing app workflow and Guardian authorization where applicable.',
      'The following Gamewave Royal preferences are user-selected context permissions, not independent authorization to execute actions: ' + JSON.stringify(royalPreferences) + '.',
      'Only use Gamewave activity signals explicitly supplied by the app and covered by enabled permissions. Do not infer or claim access to unprovided activity. Never inspect or request private message contents, credentials, payment details or sensitive account data.',
      'User request: ' + prompt,
    ].join('\n'),
    history,
    mode: 'royal',
    royalPreferences,
  };

  try {
    const upstream = await fetch(origin + (residentDispatch ? '/api/royal/residents' : '/api/royal/companion'), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-supabase-auth': auth,
        accept: request.headers.get('accept') || 'text/event-stream, application/json',
      },
      body: JSON.stringify(forwarded),
      cache: 'no-store',
      signal: request.signal,
    });
    const headers = new Headers();
    for (const name of ['content-type', 'cache-control', 'connection', 'x-royal-companion']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set('cache-control', 'no-store');
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown upstream error.';
    console.error('[Gamewave Royal] Companion request failed:', detail);
    return NextResponse.json({ error: 'The shared Royal gateway request failed.', detail }, { status: 502 });
  }
}
