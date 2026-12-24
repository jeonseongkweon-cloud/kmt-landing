-- Apply as postgres in one transaction, with sender stopped.
begin;
do $$begin
 if current_user<>'postgres' then raise exception 'Apply as postgres'; end if;
end$$;
set local lock_timeout='4s';
lock table public.attendance, public.sms_outbox in share row exclusive mode;
do $$begin
 if exists(select from public.sms_outbox where attendance_id is not null and status in ('pending','sending'))
 then raise exception '기존 출석 문자 대기 및 발송 중 내역 확인 필요'; end if;
end$$;
create schema kmt_delivery;
revoke all on schema kmt_delivery from public,anon,authenticated;
create table kmt_delivery.review(
 token uuid primary key default gen_random_uuid(), actor uuid not null, attendance_id uuid not null,
 fingerprint bytea not null, expires timestamptz not null default clock_timestamp()+interval '90 seconds');
create table kmt_delivery.approval(
 outbox_id uuid primary key references public.sms_outbox(id), day date not null,
 student_id uuid not null, guardian_id uuid not null, phone_key bytea not null,
 fingerprint bytea not null, actor uuid not null, device text not null, approved_at timestamptz default clock_timestamp(),
 unique(day,student_id,guardian_id),unique(day,student_id,phone_key));
create table kmt_delivery.history(
 at_time timestamptz default clock_timestamp(),attendance_id uuid,actor uuid,device text,
 previous text, current_state text, checked_at timestamptz);
alter table kmt_delivery.history enable row level security;
alter table kmt_delivery.approval enable row level security;
alter table kmt_delivery.review enable row level security;

create function kmt_delivery.device() returns text language sql stable set search_path='' as $$
 select coalesce(nullif(left(regexp_replace(
 coalesce(substring(nullif(current_setting('request.headers',true),'')::jsonb->>'x-client-info' from '^kmt-[a-zA-Z0-9_-]+$'),''),
 '[^a-zA-Z0-9_-]','','g'),48),''),'legacy') $$;

-- Replace the automatic trigger. An attendance write can only cancel a pending item.
create or replace function public.kmt_queue_attendance_sms() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.student_id is null and tg_op='INSERT' then return new; end if;
 if tg_op='UPDATE' and (old.status,old.checked_out_at,old.student_id,old.checked_at,old.attendance_date,old.session_id)
 is not distinct from (new.status,new.checked_out_at,new.student_id,new.checked_at,new.attendance_date,new.session_id)
 then return new; end if;
 insert into kmt_delivery.history values(default,new.id,auth.uid(),kmt_delivery.device(),
 case when old.checked_out_at is not null then 'checked_out' else old.status end,
 case when new.checked_out_at is not null then 'checked_out' else new.status end,new.checked_at);
 update public.sms_outbox o set status='cancelled',last_error='출석 정보 변경'
 where o.status='pending' and o.attendance_id is not null and (o.attendance_id=new.id or
 (o.student_id=new.student_id and exists(select from public.attendance a where a.id=o.attendance_id
 and a.attendance_date=new.attendance_date and a.checked_at<=new.checked_at)));
 return new;
end$$;
drop trigger attendance_queue_sms on public.attendance;
create trigger attendance_queue_sms after insert or update on public.attendance
 for each row execute function public.kmt_queue_attendance_sms();

-- A view of the exact recipient set, locked again at confirmation and handoff.
create function kmt_delivery.snapshot(aid uuid) returns jsonb language plpgsql set search_path='' as $$
declare a public.attendance; s public.students; recipients jsonb; body text;
begin
 select * into a from public.attendance where id=aid for update;
 if not found or a.student_id is null or a.status not in ('present','late') or a.checked_out_at is not null
 or a.attendance_date<>(clock_timestamp() at time zone 'Asia/Seoul')::date
 or (a.checked_at at time zone 'Asia/Seoul')::date<>a.attendance_date
 or a.checked_at>clock_timestamp()+interval '5 seconds'
 or exists(select from public.attendance b where b.student_id=a.student_id and b.id<>aid
 and b.attendance_date=a.attendance_date and b.checked_at>=a.checked_at) then return null; end if;
 perform 1 from public.sms_settings where id=1 and attendance_enabled for share;
 if not found then return null; end if;
 select * into strict s from public.students where id=a.student_id for share;
 perform 1 from public.enrollments where student_id=s.id and status='재원' for share;
 if not found then return null; end if;
 perform 1 from public.guardians where student_id=s.id order by id for share;
 select jsonb_agg(to_jsonb(g) order by g.id) into recipients from (
 select distinct on (phone_digits) id,name,phone_digits from
 (select id,name,regexp_replace(phone,'[^0-9]','','g') phone_digits,position
 from public.guardians where student_id=s.id and sms_enabled) numbered
 where phone_digits ~ '^01[016789][0-9]{7,8}$' order by phone_digits,position,id) g;
 body:=public.kmt_render_attendance_sms(s.name,a.checked_at);
 if recipients is null or nullif(btrim(body),'') is null then return null; end if;
 return jsonb_build_object('attendance',a.id,'student',s.id,'code',s.student_code,'name',s.name,
 'photo',s.photo_url,'checked',extract(epoch from a.checked_at),'rev',extract(epoch from a.updated_at),
 'day',a.attendance_date,'message',body,'targets',recipients);
end$$;
create function kmt_delivery.digest(v text) returns bytea language sql immutable strict set search_path='' as $$
 select sha256(convert_to(v,'UTF8')) $$;
create function kmt_delivery.admin() returns void language plpgsql set search_path='' as $$
begin
 if auth.uid() is null or public.kmt_is_admin() is not true then raise exception '관리자 권한 필요'; end if;
end$$;
create function public.kmt_attendance_preview(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v jsonb; t uuid; masked jsonb;
begin
 perform kmt_delivery.admin();
 v:=kmt_delivery.snapshot(p_id);
 if v is null then raise exception '당일 출석과 문자 수신 설정을 확인하세요.'; end if;
 delete from kmt_delivery.review where expires<clock_timestamp();
 insert into kmt_delivery.review(actor,attendance_id,fingerprint)
 values(auth.uid(),p_id,kmt_delivery.digest(v::text)) returning token into t;
 select jsonb_agg(jsonb_build_object('label',coalesce(nullif(g->>'name',''),'보호자'),
 'suffix',right(g->>'phone_digits',4))) into masked from jsonb_array_elements(v->'targets') g;
 return (v-'targets'-'rev')||jsonb_build_object('targets',masked,'token',t);
end$$;
create function public.kmt_attendance_confirm(p_token uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare r kmt_delivery.review; v jsonb; g jsonb; sid uuid; oid uuid; n int:=0;
begin
 perform kmt_delivery.admin();
 delete from kmt_delivery.review where token=p_token and actor=auth.uid() returning * into r;
 if not found then raise exception '다시 확인하세요.'; end if;
 v:=kmt_delivery.snapshot(r.attendance_id);
 if r.expires<=clock_timestamp() or r.fingerprint is distinct from kmt_delivery.digest(v::text)
 then raise exception '만료 또는 정보 변경. 다시 확인하세요.'; end if;
 sid:=(v->>'student')::uuid;
 for g in select * from jsonb_array_elements(v->'targets') loop
  if exists(select from public.sms_outbox o join public.attendance a on a.id=o.attendance_id
    where o.student_id=sid and (a.attendance_date=(v->>'day')::date or
    (o.created_at at time zone 'Asia/Seoul')::date=(v->>'day')::date)
    and (o.guardian_id=(g->>'id')::uuid or o.recipient_phone=g->>'phone_digits'))
  then raise exception '오늘 이미 요청한 출석 문자입니다.'; end if;
  insert into public.sms_outbox(attendance_id,student_id,guardian_id,recipient_name,recipient_phone,message)
   values(r.attendance_id,sid,(g->>'id')::uuid,g->>'name',g->>'phone_digits',v->>'message') returning id into oid;
  insert into kmt_delivery.approval values(oid,(v->>'day')::date,sid,(g->>'id')::uuid,
   kmt_delivery.digest(g->>'phone_digits'),r.fingerprint,auth.uid(),kmt_delivery.device(),default);
  n:=n+1;
 end loop;
 return n;
end$$;
revoke all on function public.kmt_attendance_preview(uuid),public.kmt_attendance_confirm(uuid) from public,anon;
grant execute on function public.kmt_attendance_preview(uuid),public.kmt_attendance_confirm(uuid) to authenticated;

-- Prevent submitting the configured attendance text as an ordinary notice.
create function kmt_delivery.reserved_notice(body text,student text) returns boolean
language sql stable set search_path='' as $$
 select regexp_replace(body,'[0-9]{2}시 [0-9]{2}분','{시간}','g')
 =regexp_replace(public.kmt_render_attendance_sms(student,now()),'[0-9]{2}시 [0-9]{2}분','{시간}','g')
$$;
-- Preserve manual notices, including the original identity trigger for attendance.
CREATE OR REPLACE FUNCTION public.kmt_validate_sms_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_attendance_student uuid;
  v_guardian_student uuid;
  v_student_code text;
  v_student_name text;
begin
  if new.attendance_id is not null then
  select a.student_id into strict v_attendance_student
  from public.attendance a where a.id=new.attendance_id;
  else v_attendance_student:=new.student_id; end if;

  select g.student_id into strict v_guardian_student
  from public.guardians g where g.id=new.guardian_id;

  select s.student_code,s.name into strict v_student_code,v_student_name
  from public.students s where s.id=new.student_id;

  if new.student_id is distinct from v_attendance_student then
    raise exception '문자 원생 ID와 출석 원생 ID가 일치하지 않습니다.';
  end if;
  if new.student_id is distinct from v_guardian_student then
    raise exception '문자 원생 ID와 보호자 원생 ID가 일치하지 않습니다.';
  end if;

  if new.attendance_id is null and kmt_delivery.reserved_notice(new.message,v_student_name) then
    raise exception '출석 문자는 출석판에서 확인하세요.';
  end if;
  new.student_code_snapshot:=v_student_code;
  new.student_name_snapshot:=v_student_name;
  return new;
end;
$function$
;
create function kmt_delivery.guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception '문자 이력 삭제 불가'; end if;
 if tg_op='UPDATE' and old.attendance_id is not null and new.attendance_id is distinct from old.attendance_id
 then raise exception '출석 연결 변경 불가'; end if;
 if current_user='postgres' then return new; end if;
 if tg_op='INSERT' and new.attendance_id is null and new.status='pending' and new.attempts=0
 and new.sent_at is null and new.locked_at is null and new.locked_by is null
 and exists(select from public.guardians g where g.id=new.guardian_id and g.student_id=new.student_id
 and g.sms_enabled and regexp_replace(g.phone,'[^0-9]','','g')=new.recipient_phone)
 then return new; end if;
 if tg_op='UPDATE' and old.status='pending' and new.status='cancelled'
 and (to_jsonb(old)-'status'-'last_error'-'updated_at')=(to_jsonb(new)-'status'-'last_error'-'updated_at')
 then new.last_error:='관리자 발송 취소'; return new; end if;
 raise exception '허용되지 않은 문자 변경';
end$$;
create trigger sms_guard before insert or update or delete on public.sms_outbox for each row execute function kmt_delivery.guard();
revoke truncate on public.sms_outbox,public.sms_logs from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.kmt_retry_sms(p_outbox_id uuid)
 RETURNS sms_outbox
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.sms_outbox;
begin
  if public.kmt_is_admin() is not true then raise exception '관리자 권한이 필요합니다.'; end if;
  update public.sms_outbox set status='pending',next_attempt_at=now(),locked_at=null,locked_by=null,last_error=null
  where attendance_id is null and id=p_outbox_id and status in ('failed','cancelled') returning * into v_row;
  if not found then raise exception '출석 문자 재전송 불가'; end if;
 return v_row;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.kmt_sms_finish(p_outbox_id uuid, p_device_id text, p_success boolean, p_error text DEFAULT NULL::text)
 RETURNS sms_outbox
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_row public.sms_outbox;
begin
  if public.kmt_is_admin() is not true then raise exception '관리자 권한이 필요합니다.'; end if;
  update public.sms_outbox set
    status=case when p_success then 'sent' else 'failed' end,
    sent_at=case when p_success then now() else null end,
    last_error=case when p_success then null else left(coalesce(p_error,'발송 실패'),500) end,
    locked_at=null
  where id=p_outbox_id and (status='sending' or
    (attendance_id is not null and status='failed' and last_error='결과 미확인 · 재전송 금지' and p_success))
    and locked_by=left(p_device_id,120)
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.sms_outbox
    where id=p_outbox_id and locked_by=left(p_device_id,120)
      and ((p_success and status='sent') or (not p_success and status='failed'
        and last_error is distinct from '발송결과 미확인: 중복 방지를 위해 수동 재전송 필요'));
    if v_row.id is null then raise exception '잠긴 문자 요청을 찾을 수 없습니다.'; end if;
  end if;
  if p_success then update public.sms_sender_status set
    last_sent_at=coalesce(v_row.sent_at,now()),last_seen_at=now() where id=1; end if;
  return v_row;
end;
$function$
;
-- SenderService calls claim immediately before handing the text to SmsManager.
create or replace function public.kmt_sms_claim_next(p_device_id text)
returns table(id uuid,recipient_phone text,message text,student_name text,attempts smallint)
language plpgsql security definer set search_path='' as $$
declare o public.sms_outbox; v jsonb; valid boolean; student text;
begin
 perform kmt_delivery.admin();
 if nullif(btrim(p_device_id),'') is null then raise exception '발신 기기 필요'; end if;
 update public.sms_outbox b set status='failed',locked_at=null,
 last_error='발송결과 미확인: 중복 방지를 위해 수동 재전송 필요'
 where b.status='sending' and b.locked_at<clock_timestamp()-interval '5 minutes' and b.attendance_id is null;
 update public.sms_outbox b set status='failed',locked_at=null,last_error='결과 미확인 · 재전송 금지'
 where b.status='sending' and b.locked_at<clock_timestamp()-interval '5 minutes' and b.attendance_id is not null;
 for o in select b.* from public.sms_outbox b where b.status='pending' and b.next_attempt_at<=clock_timestamp()
 order by b.created_at,b.id limit 10 for update skip locked loop
  begin
   select s.name into student from public.students s where s.id=o.student_id;
   if o.attendance_id is null then
    perform 1 from public.guardians g where g.id=o.guardian_id and g.student_id=o.student_id
     and g.sms_enabled and regexp_replace(g.phone,'[^0-9]','','g')=o.recipient_phone
     and o.recipient_phone ~ '^[0-9]{10,11}$' for share;
    valid:=found and not kmt_delivery.reserved_notice(o.message,student);
   else
    perform 1 from public.sms_sender_status d where d.id=1 and d.is_enabled
      and d.device_id=left(p_device_id,120) and d.last_seen_at>=clock_timestamp()-interval '90 seconds' for share;
    if not found then continue; end if;
    perform 1 from public.attendance a where a.id=o.attendance_id for update nowait;
    v:=kmt_delivery.snapshot(o.attendance_id);
    valid:=o.attempts=0 and o.sent_at is null and v is not null and o.student_id=(v->>'student')::uuid
     and o.message=v->>'message' and student=o.student_name_snapshot and o.student_code_snapshot=v->>'code'
     and exists(select from kmt_delivery.approval p where p.outbox_id=o.id and p.student_id=o.student_id
     and p.guardian_id=o.guardian_id and p.day=(clock_timestamp() at time zone 'Asia/Seoul')::date
     and p.phone_key=kmt_delivery.digest(o.recipient_phone) and p.fingerprint=kmt_delivery.digest(v::text))
     and exists(select from jsonb_array_elements(v->'targets') g where (g->>'id')::uuid=o.guardian_id
      and g->>'phone_digits'=o.recipient_phone and g->>'name' is not distinct from o.recipient_name)
     and not exists(select from public.sms_outbox b where b.id<>o.id and b.student_id=o.student_id
      and b.attendance_id is not null and (b.guardian_id=o.guardian_id or b.recipient_phone=o.recipient_phone)
      and (b.created_at at time zone 'Asia/Seoul')::date=(v->>'day')::date);
   end if;
   if valid is not true then
    update public.sms_outbox b set status='cancelled',last_error='발송 직전 검증 실패' where b.id=o.id;
    continue;
   end if;
   update public.sms_outbox b set status='sending',attempts=b.attempts+1,locked_at=clock_timestamp(),
    locked_by=left(p_device_id,120),last_error=null where b.id=o.id and b.status='pending';
   if found then return query select o.id,o.recipient_phone,o.message,student,(o.attempts+1)::smallint; return; end if;
  exception when lock_not_available then continue;
  end;
 end loop;
end$$;
revoke all on all functions in schema kmt_delivery from public,anon,authenticated;
revoke all on all tables in schema kmt_delivery from public,anon,authenticated;
revoke all on function public.kmt_sms_claim_next(text),public.kmt_sms_finish(uuid,text,boolean,text),public.kmt_retry_sms(uuid) from public,anon;
grant execute on function public.kmt_sms_claim_next(text),public.kmt_sms_finish(uuid,text,boolean,text),public.kmt_retry_sms(uuid) to authenticated;
commit;
