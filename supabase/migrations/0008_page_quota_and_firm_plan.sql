-- Count pages, not requests, and add the Firm plan.
--
-- Run this BEFORE deploying the code that sends p_pages. The old code keeps
-- working afterwards because p_pages defaults to 1.
--
-- consume_page used to take one unit per request whatever the document's
-- length, so "200 pages" could mean thousands. Paid plans now take one unit
-- per page. Credits and the free quota still take one unit per conversion:
-- nobody holding a credit balance loses value.
--
--   week_pass  $7 once   200 pages in 7 days
--   pro        $15/mo    300 pages per 30 days (founding members: 200)
--   firm       $39/mo    1000 pages per 30 days

begin;

-- Dropped rather than overloaded: two versions with defaults are ambiguous.
drop function if exists public.consume_page(uuid);
drop function if exists public.refund_page(uuid, text);

create or replace function public.consume_page(p_user_id uuid, p_pages integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  u record;
  v_plan text;
  v_cap integer;
  v_pages integer := greatest(coalesce(p_pages, 1), 1);
begin
  select * into u from public.users where id = p_user_id for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'user_not_found');
  end if;

  v_plan := u.plan;

  if v_plan = 'week_pass' and (u.plan_expires_at is null or u.plan_expires_at < now()) then
    update public.users set plan = 'free', plan_expires_at = null where id = p_user_id;
    v_plan := 'free';
  end if;

  if v_plan in ('free', 'pro', 'pro_yearly', 'firm') and u.usage_period_start < now() - interval '30 days' then
    update public.users set pages_used = 0, usage_period_start = now() where id = p_user_id;
    u.pages_used := 0;
  end if;

  v_cap := case
    when v_plan = 'week_pass' then 200
    when v_plan = 'firm' then 1000
    when v_plan in ('pro', 'pro_yearly') and u.founding_member then 200
    when v_plan in ('pro', 'pro_yearly') then 300
    else null
  end;

  if v_cap is not null then
    if u.pages_used + v_pages <= v_cap then
      update public.users set pages_used = pages_used + v_pages where id = p_user_id;
      return jsonb_build_object('allowed', true, 'source', 'plan', 'plan', v_plan,
        'remaining', v_cap - u.pages_used - v_pages);
    end if;
    return jsonb_build_object('allowed', false, 'reason', 'quota_exceeded', 'plan', v_plan,
      'remaining', greatest(v_cap - u.pages_used, 0));
  end if;

  if coalesce(u.credits, 0) > 0 then
    update public.users set credits = credits - 1 where id = p_user_id;
    return jsonb_build_object('allowed', true, 'source', 'credits', 'plan', 'free',
      'remaining', u.credits - 1);
  end if;

  if u.pages_used < 3 then
    update public.users set pages_used = pages_used + 1 where id = p_user_id;
    return jsonb_build_object('allowed', true, 'source', 'free_quota', 'plan', 'free',
      'remaining', 3 - u.pages_used - 1);
  end if;

  return jsonb_build_object('allowed', false, 'reason', 'quota_exceeded', 'plan', 'free', 'remaining', 0);
end;
$$;

-- pages_used may go below zero: a Week Pass bought on top of a subscription is
-- stored as -200 (see the Paddle webhook), so only the free quota is floored.
create or replace function public.refund_page(p_user_id uuid, p_source text, p_pages integer default 1)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_source = 'credits' then
    update public.users set credits = credits + 1 where id = p_user_id;
  elsif p_source = 'plan' then
    update public.users set pages_used = pages_used - greatest(coalesce(p_pages, 1), 1) where id = p_user_id;
  elsif p_source = 'free_quota' then
    update public.users set pages_used = greatest(pages_used - 1, 0) where id = p_user_id;
  end if;
end;
$$;

revoke all on function public.consume_page(uuid, integer) from public, anon, authenticated;
revoke all on function public.refund_page(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.consume_page(uuid, integer) to service_role;
grant execute on function public.refund_page(uuid, text, integer) to service_role;

commit;
