-- This schema is private and is not part of the Supabase Data API.
revoke all on schema florence_v1 from public,anon,authenticated,service_role;
revoke all on all tables in schema florence_v1 from public,anon,authenticated,service_role;
grant usage on schema florence_v1 to florence_runtime;
grant select on children,permissions,revisions to florence_runtime;
grant insert on revisions,events to florence_runtime;
grant select,insert,update,delete on sessions to florence_runtime;
alter table permissions enable row level security;
alter table children enable row level security;
alter table sessions enable row level security;
alter table revisions enable row level security;
alter table events enable row level security;

create policy own_session on sessions to florence_runtime
    using (sid = (select current_setting('florence.sid',true)))
    with check (sid = (select current_setting('florence.sid',true)));
create policy grants_read on permissions for select to florence_runtime
    using (actor = (select current_setting('florence.actor',true)) and purpose = 'care');
create policy children_read on children for select to florence_runtime
    using (exists (select 1 from permissions p where p.child=children.child));
create policy records_read on revisions for select to florence_runtime
    using (child = (select current_setting('florence.child',true)) and
        exists (select 1 from permissions p where p.child=revisions.child and p.kind=revisions.kind));
create policy records_add on revisions for insert to florence_runtime
    with check (child = (select current_setting('florence.child',true)) and
        author = (select current_setting('florence.actor',true)) and
        exists (select 1 from permissions p where p.child=revisions.child and p.kind=revisions.kind and p.editable=1));
create policy events_add on events for insert to florence_runtime
    with check (actor = (select current_setting('florence.actor',true)) and
        child = (select current_setting('florence.child',true)));

-- Deny replay even if permissions are removed then restored between requests.
create function florence_v1.invalidate_grants() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
    delete from florence_v1.sessions where actor=old.actor;
    return null;
end $$;
revoke all on function florence_v1.invalidate_grants() from public, anon, authenticated;
create trigger on_grant_changed after update or delete on permissions
    for each row execute function florence_v1.invalidate_grants();

create function florence_v1.expire_sessions() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
    delete from florence_v1.sessions where expires < extract(epoch from now())::bigint;
    return null;
end $$;
revoke all on function florence_v1.expire_sessions() from public, anon, authenticated;
create trigger session_cleanup after insert on sessions for each statement
    execute function florence_v1.expire_sessions();
