-- Shared definitions. The server canonicalizes timestamps as fixed-width UTC.
create table children (
    child text primary key check (length(child)>2 and child like '_%/_%'),
    name text not null
);
create table permissions (
    actor text not null,
    child text not null references children,
    kind text not null check (kind in ('routine','health')),
    purpose text not null check (purpose='care'),
    editable integer not null check (editable in (0,1)),
    primary key (actor, child, kind, purpose)
);
create index permissions_child on permissions(child);
create table sessions (
    sid text primary key,
    actor text not null,
    child text not null references children,
    generation text not null,
    scope_hash text not null,
    selected integer not null check (selected in (0,1)),
    expires bigint not null,
    pending text,
    readback text,
    last_call bigint not null default 0
);
create index sessions_expiry on sessions(expires);
create table revisions (
    id text primary key,
    child text not null references children,
    kind text not null check (kind in ('routine','health')),
    author text not null,
    occurred text not null,
    recorded text not null,
    body text not null check (length(body)>0),
    pin text check (pin in ('pinned','review','handoff')),
    replaces text unique,
    withdrawn integer not null default 0 check (withdrawn in (0,1)),
    generation text,
    unique (child,kind,id),
    foreign key (child,kind,replaces) references revisions(child,kind,id),
    check (replaces is null or replaces<>id)
);
create index revisions_timeline on revisions(child,kind,recorded desc,id);
create index revisions_pins on revisions(child, pin) where pin is not null;
create table events (
    id text primary key,
    actor text not null,
    child text not null,
    event text not null,
    revision text,
    at_utc text not null
);
create index events_subject on events(child, at_utc);
