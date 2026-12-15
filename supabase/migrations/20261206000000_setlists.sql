-- Setlists: a running order of songs (e.g. for a gig). A song can be in
-- several; a setlist only lists song ids, so deleting one never deletes songs.
create table if not exists public.setlists (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  song_ids text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists setlists_user_id_idx on public.setlists (user_id);

-- Everyone sees and changes only their own setlists.
alter table public.setlists enable row level security;

drop policy if exists "Users manage their own setlists" on public.setlists;
create policy "Users manage their own setlists"
  on public.setlists
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.setlists from anon;
