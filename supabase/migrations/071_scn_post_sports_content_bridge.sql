-- KUS Sports -> KUS Post one-way content bridge.
-- Posts remain owned by KUS Post; source identity and attribution are retained.
alter table public.feed_posts
  add column if not exists source_app text,
  add column if not exists source_content_id text,
  add column if not exists source_content_type text,
  add column if not exists source_label text,
  add column if not exists source_url text,
  add column if not exists source_metadata jsonb not null default '{}'::jsonb;

alter table public.feed_posts
  drop constraint if exists feed_posts_source_app_check;
alter table public.feed_posts
  add constraint feed_posts_source_app_check
  check (source_app is null or source_app = 'kus-sports');

alter table public.feed_posts
  drop constraint if exists feed_posts_source_content_type_check;
alter table public.feed_posts
  add constraint feed_posts_source_content_type_check
  check (source_content_type is null or source_content_type in ('article','match','live_stream','video','event','sports_update'));

create unique index if not exists feed_posts_sports_source_user_unique
  on public.feed_posts (user_id, source_app, source_content_id)
  where source_app = 'kus-sports' and source_content_id is not null;

create index if not exists feed_posts_sports_source_created_idx
  on public.feed_posts (created_at desc)
  where source_app = 'kus-sports';
