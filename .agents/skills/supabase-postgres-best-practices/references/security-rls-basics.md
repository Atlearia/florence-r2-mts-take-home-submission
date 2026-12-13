---
title: Enable Row Level Security for Multi-Tenant Data
impact: CRITICAL
impactDescription: Database-enforced tenant isolation, prevent data leaks
tags: rls, row-level-security, multi-tenant, security
---

## Enable Row Level Security for Multi-Tenant Data

Florence adaptation. The orders example illustrates a single owner. For shared care records, use [scoped grants](../../florence-records/references/records.md) and a restricted runtime role. Only a trusted server may establish identity. Do not expose arbitrary SQL or accept a caller-supplied identity. Account for existing session state in pools and test switches with a real runtime role.

Row Level Security (RLS) enforces data access at the database level, ensuring users only see their own data.

**Incorrect (application-level filtering only):**

```sql
-- Relying only on application to filter
select * from orders where user_id = $current_user_id;

-- Bug or bypass means all data is exposed!
select * from orders;  -- Returns ALL orders
```

**Correct (database-enforced RLS):**

```sql
-- Enable RLS on the table
alter table orders enable row level security;

-- Create policy for users to see only their orders
create policy orders_user_policy on orders
  for all
  using (user_id = current_setting('app.current_user_id')::bigint);

-- Force RLS even for table owners
alter table orders force row level security;

-- Use transaction-local context to avoid carrying a user into the next request
begin;
set local app.current_user_id = '123';
select * from orders;  -- Only returns orders for user 123
commit;
```

An alternative policy for the authenticated role follows. Avoid installing both examples together. Check the behavior of [permissive policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) and [SET LOCAL](https://www.postgresql.org/docs/current/sql-set.html).

```sql
create policy orders_user_policy on orders
  for all
  to authenticated
  using (user_id = auth.uid());
```

Reference: [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
