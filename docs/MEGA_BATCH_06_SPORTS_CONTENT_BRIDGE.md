# Mega-batch 6: KUS Sports -> KUS Post content bridge

## Direction and ownership
- One-way publishing from KUS Sports into KUS Post.
- No KUS Post -> KUS Sports feed import or reverse synchronization.
- KUS Post remains the owner of feed_posts, comments, likes, saves, quote reposts, moderation and creator identity.
- The bridge stores an attributed text/link post in KUS Post; it does not copy or rehost third-party media.

## API
- POST /api/ecosystem/sports-posts
- Requires a signed-in Supabase user access token.
- Uses the user's JWT and the KUS Post anon key, so the existing feed_posts RLS insert policy remains enforced.
- Author name/avatar are read from the authenticated user's KUS Post profile, not accepted from the caller.
- Source app is fixed server-side to kus-sports.
- Source type is allowlisted; source URL must be HTTP(S).
- Idempotency is enforced per user/source item with a partial unique index.
- No service-role key or new shared secret is required.

## Provenance
feed_posts gains source_app, source_content_id, source_content_type, source_label, source_url and source_metadata. KUS Post feed cards show the Sports origin and original source link.

## Media and rights
- No source media bytes are copied.
- External videos remain provider links.
- No stream URLs, private broadcasts, stream keys or protected media are accepted by the bridge.
- Existing post moderation and user deletion behavior remains owned by KUS Post.

## Identity boundary
Both apps currently use the shared KUS auth storage key and the connected Supabase Auth project. The bridge calls the KUS Post API with the user's bearer token and relies on destination RLS. It does not directly query KUS Post tables from KUS Sports. If the apps move to separate Auth projects, this API will need an explicit account-linking/token-exchange contract before that migration.
