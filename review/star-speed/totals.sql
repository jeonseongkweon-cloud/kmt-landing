-- Review only. Apply before publishing the new client. No student data is modified.
begin;
create function public.kmt_star_room_totals()
returns table(student_id uuid, stars bigint, adjustments bigint, current_adjustment bigint)
language sql stable security invoker set search_path='' as $$
  with earned as (
    select e.student_id,sum(e.amount) as stars
    from public.star_events e
    group by e.student_id
  ), corrections as (
    select a.student_id,sum(a.adjustment) as total,
      sum(a.adjustment) filter(where a.year_month=to_char(now() at time zone 'Asia/Seoul','YYYY-MM')) as current_value
    from public.kmt_star_monthly_adjustments a group by a.student_id
  )
  select coalesce(e.student_id,c.student_id),coalesce(e.stars,0),coalesce(c.total,0),coalesce(c.current_value,0)
  from earned e full join corrections c on c.student_id=e.student_id
  where (select public.kmt_is_admin()) is true;
$$;
revoke all on function public.kmt_star_room_totals() from public,anon;
grant execute on function public.kmt_star_room_totals() to authenticated;
commit;
