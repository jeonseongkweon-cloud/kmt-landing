import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SINGLE_OWNER_EMAIL="jeonseongkweon@gmail.com";
const isSingleOwner=session=>String(session?.user?.email||"").trim().toLowerCase()===SINGLE_OWNER_EMAIL;

const cfg=window.KMT_ATTENDANCE_CONFIG;
const db=createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{global:{headers:{"X-Client-Info":"kmt-"+(localStorage.kmtDevice||(localStorage.kmtDevice=crypto.randomUUID()))}},auth:{persistSession:true,detectSessionInUrl:true,flowType:"pkce"}});
const $=id=>document.getElementById(id);
const state={periods:[],students:[],session:null,records:[],smsRows:[],period:null,attendedOnly:false,sortMode:localStorage.getItem("kmt-attendance-sort")||"period",realtimeChannel:null,realtimeTimer:null};
const statusText={present:"출석",late:"출석",absent:"결석",cancelled:"미처리",checked_out:"귀가"};

function clean(v){return v==null?"":String(v).trim()}
function escapeHtml(v){return clean(v).replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]))}
function localDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:cfg.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}
function localTime(value=new Date()){return new Intl.DateTimeFormat("ko-KR",{timeZone:cfg.timezone,hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(value))}
let indexedRecords, latestRecords;
function recordFor(id){
  if(indexedRecords!==state.records){
    indexedRecords=state.records;latestRecords=new Map();
    for(const row of state.records){
      const old=latestRecords.get(row.student_id);
      if(!old||Date.parse(row.checked_at)>Date.parse(old.checked_at))latestRecords.set(row.student_id,row);
    }
  }
  return latestRecords.get(id);
}
function displayStatus(r){return r?.checked_out_at&&["present","late"].includes(r.status)?"checked_out":r?.status==="cancelled"?"":(r?.status||"")}
function smsFor(attendanceId){return state.smsRows?.filter(r=>r.attendance_id===attendanceId)||[]}
function smsLabel(rows){
  const labels={pending:"발송 대기",sending:"발송 중 · 회수 불가",sent:"발송 완료 · 회수 불가",failed:"실패 · 결과 확인 필요",cancelled:"취소"};
  return [...new Set(rows.map(r=>labels[r.status]||"상태 확인 필요"))].join(" / ")||"미발송";
}
let reviewing=false;
async function reviewSms(button,student,record){
  if(reviewing)return;
  reviewing=true;button.disabled=true;
  const box=document.createElement("dialog");
  box.className="sms-review";
  try{
    const {data:v,error}=await db.rpc("kmt_attendance_preview",{p_id:record.id});
    if(error)throw error;
    if(v.student!==student.id||v.attendance!==record.id||v.name!==student.name||!v.targets.length)
      throw Error("출석 정보를 다시 불러와 주세요.");
    box.innerHTML='<h2>학부모 문자 발송 확인</h2><section></section><p></p><blockquote></blockquote><small>발송이 시작되면 회수할 수 없습니다.</small><footer><button autofocus>닫기</button><button class="sms-open">확인 후 발송</button></footer>';
    const photo=document.createElement(v.photo?"img":"span");
    if(v.photo){photo.alt="학생 사진";photo.src=v.photo}
    else photo.textContent="사진 없음";
    box.querySelector("section").append(photo,v.name+" · "+localTime(v.checked*1000)+" 출석");
    box.querySelector("p").textContent=v.targets.map(t=>t.label+"  ·  ***-****-"+t.suffix).join("\n");
    box.querySelector("blockquote").textContent=v.message;
    const [close,send]=box.querySelectorAll("button");
    send.textContent=v.targets.length+"건 확인 후 발송";
    document.body.append(box);
    const ok=await new Promise(resolve=>{
      close.onclick=()=>box.close();
      send.onclick=()=>{send.disabled=true;box.close("send")};
      box.onclose=()=>resolve(box.returnValue==="send");
      box.showModal();
    });
    if(!ok)return;
    const result=await db.rpc("kmt_attendance_confirm",{p_token:v.token});
    if(result.error)throw result.error;
    toast("발송 요청 "+result.data+"건 등록");
  }catch(e){alert("문자 상태를 확인하세요. 자동 재시도하지 않습니다.\n"+e.message)}
  finally{box.remove();button.disabled=false;reviewing=false;await refreshSms()}
}
function toast(msg){const el=$("toast");el.textContent=msg;el.classList.add("show");clearTimeout(window.__toast);window.__toast=setTimeout(()=>el.classList.remove("show"),1800)}
function setSaving(text){$("saveStatus").textContent=text}
function playAttendanceSuccessSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=window.__kmtAttendanceAudio||(window.__kmtAttendanceAudio=new C());if(ctx.state==="suspended")ctx.resume();const now=ctx.currentTime;[[660,0],[990,.1]].forEach(([f,d],i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type=i?"triangle":"sine";o.frequency.setValueAtTime(f,now+d);g.gain.setValueAtTime(.0001,now+d);g.gain.exponentialRampToValueAtTime(i===1?.12:.1,now+d+.015);g.gain.exponentialRampToValueAtTime(.0001,now+d+.25);o.connect(g).connect(ctx.destination);o.start(now+d);o.stop(now+d+.27)})}catch(e){console.warn("[ATTENDANCE SOUND]",e)}}
function speakAttendance(text){if(!("speechSynthesis"in window))return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang="ko-KR";u.rate=1.14;u.pitch=1.15;u.volume=1;const voices=speechSynthesis.getVoices();u.voice=voices.find(v=>/ko-KR/i.test(v.lang))||null;speechSynthesis.speak(u)}
function showAttendanceSuccess(student){const card=document.querySelector(`.student-card[data-student="${student.id}"]`);if(card){card.classList.remove("attendance-success");void card.offsetWidth;card.classList.add("attendance-success");setTimeout(()=>card.classList.remove("attendance-success"),900)}const old=$("attendanceSuccessFlash");old.innerHTML=`<span>✓</span><strong>${escapeHtml(student.name)}</strong><small>출석 완료!</small>`;old.hidden=false;clearTimeout(window.__attendanceSuccess);window.__attendanceSuccess=setTimeout(()=>old.hidden=true,1150);playAttendanceSuccessSound();speakAttendance(`${student.name} 출석 완료!`)}
function phoneDigits(v){return clean(v).replace(/\D/g,"")}
function sharedPhoneStudents(student){
  const phones=new Set((student.guardians||[]).filter(g=>g.sms_enabled).map(g=>phoneDigits(g.phone)).filter(p=>p.length>=10));
  if(!phones.size)return [];
  return state.students.filter(s=>s.id!==student.id&&(s.guardians||[]).some(g=>g.sms_enabled&&phones.has(phoneDigits(g.phone))));
}

function startClock(){const tick=()=>{const d=new Date();$("todayLabel").textContent=new Intl.DateTimeFormat("ko-KR",{timeZone:cfg.timezone,year:"numeric",month:"long",day:"numeric",weekday:"short"}).format(d);$("clockLabel").textContent=localTime(d)};tick();setInterval(tick,15000)}

async function login(){
  $("loginMessage").textContent="관장 계정 확인 화면으로 이동합니다...";
  const {error}=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.href}});
  if(error) $("loginMessage").textContent=error.message;
}

async function boot(){
  const {data:{session},error}=await db.auth.getSession();
  if(error){ toast(`로그인 확인 실패: ${error.message}`); return; }
  if(!session || !isSingleOwner(session)){
    $("attendanceApp").hidden=true;
    $("loginScreen").hidden=false;
    return;
  }
  if(!$("attendanceApp").hidden)return;
  $("loginScreen").hidden=true;
  $("attendanceApp").hidden=false;
  startClock();
  await loadPeriods();
}

async function loadPeriods(){
  const [pRes,sRes]=await Promise.all([
    db.from("class_periods").select("id,code,name,start_time,end_time,sort_order").eq("is_active",true).order("sort_order"),
    db.from("students").select("id,student_code,name,photo_url,guardians(name,phone,sms_enabled),enrollments(class_period_id,class_label_raw,training_days,status)").order("student_code")
  ]);
  if(pRes.error||sRes.error){toast(`자료 조회 실패: ${(pRes.error||sRes.error).message}`);return}
  state.periods=pRes.data||[];state.students=(sRes.data||[]).filter(s=>(s.enrollments?.[0]?.status||s.enrollments?.status)==="재원");
  await openUnifiedBoard();
}

function enrollment(s){return Array.isArray(s.enrollments)?(s.enrollments[0]||{}):(s.enrollments||{})}
function trainingDaysText(s){
  const values=Array.isArray(enrollment(s).training_days)?enrollment(s).training_days:[];
  const days=[...new Set(values.map(v=>clean(v).replace(/요일$/,"")).filter(Boolean))];
  if(!days.length)return "";
  const order=["월","화","수","목","금","토","일"];
  const sorted=[...order.filter(day=>days.includes(day)),...days.filter(day=>!order.includes(day))];
  if(["월","화","수","목","금"].every(day=>sorted.includes(day)))return "";
  return sorted.join(" · ");
}
function periodOrder(s){const id=enrollment(s).class_period_id,index=state.periods.findIndex(p=>p.id===id);return index<0?999:index}
function attendanceStatusRank(s){const status=displayStatus(recordFor(s.id));return !status?0:status==="absent"?1:status==="checked_out"?2:3}
const nameOrder=new Intl.Collator("ko");
function sortedStudents(){return [...state.students].sort((a,b)=>attendanceStatusRank(a)-attendanceStatusRank(b)||(state.sortMode==="name"?nameOrder.compare(a.name,b.name):periodOrder(a)-periodOrder(b)||nameOrder.compare(a.name,b.name)))}
async function openUnifiedBoard(){
  const period=state.periods.find(p=>p.code==="OTHER")||state.periods[0];
  if(!period){toast("활성 수업부가 없습니다.");return}
  state.period=period;setSaving("오늘 수업을 여는 중...");
  let {data:existing,error:findError}=await db.from("class_sessions").select("*").eq("session_date",localDate()).eq("class_period_id",period.id).maybeSingle();
  if(findError){toast(findError.message);return}
  if(!existing){const {data,error}=await db.from("class_sessions").insert({session_date:localDate(),class_period_id:period.id,status:"open"}).select().single();if(error){toast(error.message);return}existing=data}
  else if(existing.status==="closed"){const {data,error}=await db.from("class_sessions").update({status:"open",ended_at:null}).eq("id",existing.id).select().single();if(error){toast(error.message);return}existing=data}
  state.session=existing;await loadAttendance();startRealtime();
  $("periodScreen").hidden=true;$("classScreen").hidden=false;$("sessionDate").textContent=localDate();$("sessionTitle").textContent="전체 재원생 통합 출석판";$("sessionStatus").textContent="수업부와 관계없이 출석 · 귀가";setSaving("Supabase 자동저장");
}

let lastWriteVersion=0,readVersion=0, smsVersion=0, smsTimer, sessionTimer, fallback;
function paint(){
  renderStudents();renderTrials();updateStats();
}
function scheduleSms(){
  clearTimeout(smsTimer);
  if(!state.records.length||document.hidden)return;
  const pending=!state.smsRows||state.smsRows.some(x=>["pending","sending"].includes(x.status));
  smsTimer=setTimeout(refreshSms,pending?3500:30000);
}
async function refreshSms(){
  const version=++smsVersion,ids=state.records.filter(x=>x.student_id).map(x=>x.id);
  try{
    const q=ids.length?await db.from("sms_outbox").select("attendance_id,status").in("attendance_id",ids):{data:[]};
    if(version!==smsVersion)return;
    const rows=q.error?null:q.data||[];
    if(JSON.stringify(rows)!==JSON.stringify(state.smsRows)){state.smsRows=rows;renderStudents()}
  }catch{
    if(version===smsVersion){state.smsRows=null;renderStudents()}
  }finally{if(version===smsVersion)scheduleSms()}
}
async function loadAttendance(){
  const version=++readVersion,day=localDate();
  const {data,error}=await db.from("attendance").select("*").eq("attendance_date",day).order("checked_at");
  if(day!==localDate())return;
  if(version!==readVersion){if(version<=lastWriteVersion)scheduleRealtimeRefresh();return}
  if(savingStudents.size){scheduleRealtimeRefresh();return}
  if(error){toast(error.message);return}
  if(JSON.stringify(state.records)!==JSON.stringify(data||[])){
    state.records=data||[];
    state.smsRows=state.records.length?null:[];
    paint();
  }else if(!$("studentGrid").children.length)paint();
  await refreshSms();
}

function parentNameKey(value){return clean(value).normalize("NFKC").replace(/\s/g,"").toLocaleLowerCase("ko")}
function matchesParentName(name,query){
  const normalized=parentNameKey(name);
  if(!query.includes("*"))return normalized.includes(query);
  const pattern=Array.from(query),letters=Array.from(normalized);
  return letters.length===pattern.length&&pattern.every((letter,index)=>letter==="*"||letter===letters[index]);
}
function matchesParent(student,query){return (student.guardians||[]).some(g=>matchesParentName(g.name,query))}
function visibleStudents(){const list=sortedStudents(),query=parentNameKey($("parentNameSearch").value);if(query)return list.filter(s=>matchesParent(s,query));return state.attendedOnly?list.filter(s=>["present","late"].includes(recordFor(s.id)?.status)&&!recordFor(s.id)?.checked_out_at):list}
function renderParentResults(students){
  const results=$("parentSearchResults"),query=parentNameKey($("parentNameSearch").value);results.replaceChildren();results.hidden=!query;if(!query)return;
  const label=document.createElement("span");label.textContent=students.length?`학생 ${students.length}명`:"검색 결과가 없습니다.";results.append(label);
  students.forEach(student=>{const button=document.createElement("button");button.type="button";button.textContent=`${(student.guardians||[]).filter(g=>matchesParentName(g.name,query)).map(g=>clean(g.name)).join(", ")} → ${student.name}`;button.onclick=()=>{
    const card=[...$("studentGrid").children].find(el=>el.dataset.student===student.id);if(!card)return;
    document.querySelectorAll(".parent-search-highlight").forEach(el=>el.classList.remove("parent-search-highlight"));card.classList.add("parent-search-highlight");card.scrollIntoView({behavior:"smooth",block:"center"});results.hidden=true;setTimeout(()=>card.classList.remove("parent-search-highlight"),2500);
  };results.append(button)});
}
function renderStudents(){
  const grid=$("studentGrid");const existing=new Map([...grid.children].map(c=>[c.dataset.student,c]));const list=visibleStudents();$("emptyMessage").hidden=list.length>0;renderParentResults(list);
  list.forEach((s,index)=>{const r=recordFor(s.id),status=displayStatus(r);
    const key=JSON.stringify([r,r&&!!state.smsRows,r&&smsFor(r.id),savingStudents.has(s.id)]);
    const previous=existing.get(String(s.id));existing.delete(String(s.id));
    if(previous?.viewKey===key){
      if(grid.children[index]!==previous)grid.insertBefore(previous,grid.children[index]||null);
      return;
    }
    previous?.remove();
    const card=document.createElement("article");card.className="student-card";card.dataset.status=status||"waiting";card.dataset.student=s.id;const photo=clean(s.photo_url),days=trainingDaysText(s);card.innerHTML=`<div class="student-main">${photo?`<img loading="lazy" decoding="async" class="photo" src="${escapeHtml(photo)}" alt="">`:`<div class="photo photo-fallback">${escapeHtml(s.name.slice(0,2))}</div>`}<strong>${escapeHtml(s.name)}</strong>${days?`<span>${escapeHtml(days)}</span>`:""}<span class="status-pill">${status?statusText[status]:"미처리"}${r&&status?` · ${localTime(status==="checked_out"?r.checked_out_at:r.checked_at)}`:""}</span></div><div class="quick-actions"><button class="p" data-action="present">출석</button><button class="o" data-action="checked_out">귀가</button><button class="a" data-action="absent">결석</button><button class="w" data-action="cancelled">미선택</button></div>`;
    const present=["present","late"].includes(status);
    card.querySelector(".p").disabled=present;
    const rows=r?smsFor(r.id):[];
    if(r&&(present||rows.length||!state.smsRows)){
      const sms=document.createElement("small");sms.className="sms-state";
      sms.textContent=state.smsRows?smsLabel(rows):"문자 상태 확인 불가";
      card.append(sms);
      if(present&&state.smsRows&&!rows.length){
        const b=document.createElement("button");b.className="sms-open";b.type="button";
        b.textContent="학부모 문자 발송";b.onclick=()=>reviewSms(b,s,r);card.append(b);
      }
    }
    card.querySelectorAll("[data-action]").forEach(btn=>btn.onclick=ev=>{
      const now=performance.now();
      if(ev.detail>1||(ev.detail&&lastPress&&now-lastPress.time<450&&Math.hypot(ev.clientX-lastPress.x,ev.clientY-lastPress.y)<14))return;
      lastPress={time:now,x:ev.clientX,y:ev.clientY};
      markStudent(s,btn.dataset.action);
    });card.viewKey=key;
    if(savingStudents.has(s.id))showPending(card);
    grid.insertBefore(card,grid.children[index]||null);
  });
  existing.forEach(c=>c.remove());
}

const savingStudents=new Set();
function showPending(card){
  card.setAttribute("aria-busy","true");
  card.querySelector(".status-pill").textContent="처리 중…";
  card.querySelectorAll("button").forEach(b=>b.disabled=true);
}
let lastPress;
async function markStudent(student,status){
  const key=student.id,old=recordFor(key),current=displayStatus(old);
  if(!state.session||savingStudents.has(key))return;
  if(state.session.status==="closed"||state.session.session_date!==localDate()){
    toast("수업 날짜와 개강 상태를 확인해 주세요.");return
  }
  if(status==="present"&&["present","late"].includes(current))return;
  if(status==="cancelled"&&!current)return;
  if(status==="checked_out"&&(!old||!["present","late"].includes(old.status))){toast("먼저 출석 처리해 주세요.");return}
  if(status==="absent"&&current==="absent")status="cancelled";
  const payload=status==="checked_out"?{checked_out_at:old.checked_out_at?null:new Date().toISOString()}:
    status==="cancelled"?{status,checked_out_at:null,points_awarded:0}:
    {session_id:old?.session_id||state.session.id,student_id:key,attendance_date:localDate(),status,checked_at:new Date().toISOString(),checked_out_at:null,points_awarded:status==="present"?1:0};
  savingStudents.add(key);lastWriteVersion=++readVersion;
  const card=document.querySelector('.student-card[data-student="'+key+'"]');
  if(card){card.viewKey=null;showPending(card)}
  setSaving(student.name+" 저장 중…");
  let saved;
  try{
    const table=db.from("attendance");
    const query=old?table.update(payload).eq("id",old.id).eq("updated_at",old.updated_at):table.insert(payload);
    const {data,error}=await query.select().single();
    if(error||!data||data.student_id!==key||data.attendance_date!==localDate()||(old&&old.id!==data.id))
      throw error||Error("출석 정보를 다시 확인하세요.");
    saved=data;
    state.records=state.records.filter(x=>x.id!==saved.id).concat(saved);
    lastWriteVersion=++readVersion;
  }catch(err){
    setSaving("저장 확인 필요");toast(student.name+" · 저장 확인 필요 · "+err.message);
    scheduleRealtimeRefresh();
  }finally{
    savingStudents.delete(key);renderStudents();updateStats();
  }
  if(!saved)return;
  const label=statusText[displayStatus(saved)]||"미선택";
  setSaving("저장 완료");toast(student.name+" · "+label);
  if(status==="present")showAttendanceSuccess(student);
  if(old||!state.smsRows)refreshSms();else scheduleSms();
}

function scheduleRealtimeRefresh(event){
  const row=event?.new;
  if(event?.eventType!=="DELETE"&&row?.id&&row.updated_at&&state.records.some(x=>x.id===row.id&&x.updated_at===row.updated_at))return;
  clearTimeout(state.realtimeTimer);
  state.realtimeTimer=setTimeout(()=>{
    if(!state.session||document.hidden)return;
    if(savingStudents.size){scheduleRealtimeRefresh();return}
    loadAttendance();
  },250);
}
async function syncSessionState(){
  if(!state.session)return;
  const {data,error}=await db.from("class_sessions").select("*").eq("id",state.session.id).maybeSingle();
  if(error||!data)return;
  state.session=data;
  $("sessionStatus").textContent="수업부와 관계없이 출석 · 귀가";
}
function startRealtime(){
  if(state.realtimeChannel||!state.session)return;
  const recover=()=>{if(!document.hidden){scheduleRealtimeRefresh();syncSessionState()}};
  const offline=()=>{if(!fallback)fallback=setInterval(recover,5000)};
  offline();
  state.realtimeChannel=db.channel("kmt-attendance-live-"+localDate())
    .on("postgres_changes",{event:"*",schema:"public",table:"attendance"},scheduleRealtimeRefresh)
    .subscribe(status=>{
      if(status==="SUBSCRIBED"){
        clearInterval(fallback);fallback=null;setSaving("Supabase 자동저장 · LIVE");
        recover();
      }else if(["CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(status)){
        offline();setSaving("LIVE 재연결 중");
      }
    });
  sessionTimer=setInterval(()=>{if(!document.hidden&&!fallback)syncSessionState()},30000);
  document.addEventListener("visibilitychange",recover);
  window.addEventListener("online",recover);
}
function updateStats(){
  const latest=state.students.map(s=>recordFor(s.id)).filter(Boolean),present=latest.filter(r=>["present","late"].includes(r.status)&&!r.checked_out_at).length,checkedOut=latest.filter(r=>["present","late"].includes(r.status)&&r.checked_out_at).length,absent=latest.filter(r=>r.status==="absent").length;$("statTotal").textContent=state.students.length;$("statPresent").textContent=present;$("statAbsent").textContent=absent;$("statCheckedOut").textContent=checkedOut;$("statTrial").textContent=state.records.filter(r=>r.status==="trial").length;$("statWaiting").textContent=Math.max(0,state.students.length-present-checkedOut-absent);
}

function renderTrials(){
  const rows=state.records.filter(r=>r.guest_name&&r.status==="trial");$("trialSection").hidden=rows.length===0;$("trialList").innerHTML=rows.map(r=>`<div class="trial-row"><div><strong>${escapeHtml(r.guest_name)}</strong><span> · ${localTime(r.checked_at)}${r.note?` · ${escapeHtml(r.note)}`:""}</span></div><button data-id="${r.id}">취소</button></div>`).join("");$("trialList").querySelectorAll("button").forEach(b=>b.onclick=()=>cancelTrial(b.dataset.id));
}

async function addTrial(ev){
  ev.preventDefault();const name=clean($("trialName").value);if(!name)return;$("trialMessage").textContent="저장 중...";const payload={session_id:state.session.id,student_id:null,guest_name:name,attendance_date:localDate(),status:"trial",checked_at:new Date().toISOString(),points_awarded:0,note:clean($("trialNote").value)||null};const old=state.records.find(r=>clean(r.guest_name).toLowerCase()===name.toLowerCase());let result;if(old)result=await db.from("attendance").update(payload).eq("id",old.id).eq("updated_at",old.updated_at).select().single();else result=await db.from("attendance").insert(payload).select().single();const {data,error}=result;if(error){$("trialMessage").textContent=error.message;return}state.records=state.records.filter(r=>r.id!==data.id);state.records.push(data);$("trialDialog").close();renderTrials();updateStats();toast(`${name} 체험 출석`);
}
async function cancelTrial(id){const {data,error}=await db.from("attendance").update({status:"cancelled",checked_at:new Date().toISOString()}).eq("id",id).select().single();if(error){toast(error.message);return}const i=state.records.findIndex(r=>r.id===id);if(i>=0)state.records[i]=data;renderTrials();updateStats()}

// Shared class memos use the existing client independently of attendance authentication.
(()=>{
  const dialog=$("classMemoDialog"),form=$("classMemoForm"),list=$("classMemoList"),message=$("classMemoMessage");
  let editingId=null,busy=false;
  function reset(){editingId=null;form.reset();$("classMemoDate").value=localDate();$("classMemoSave").textContent="저장"}
  async function load(){
    message.textContent="불러오는 중...";
    try{
      const {data,error}=await db.from("kmt_class_memos").select("id,memo_date,content,created_at").order("memo_date").order("created_at");
      if(error)throw error;
      const today=localDate();
      const rows=(data||[]).sort((a,b)=>Number(a.memo_date<today)-Number(b.memo_date<today)||a.memo_date.localeCompare(b.memo_date)||a.created_at.localeCompare(b.created_at));
      list.replaceChildren();
      for(const row of rows){
        const article=document.createElement("article"),date=document.createElement("strong"),content=document.createElement("p"),actions=document.createElement("div");
        date.textContent=new Intl.DateTimeFormat("ko-KR",{month:"long",day:"numeric",weekday:"short"}).format(new Date(row.memo_date+"T12:00:00"));
        content.textContent=row.content;actions.className="memo-actions";
        for(const [label,handler] of [["수정",()=>{if(busy)return;editingId=row.id;$("classMemoDate").value=row.memo_date;$("classMemoContent").value=row.content;$("classMemoSave").textContent="수정 저장";$("classMemoContent").focus()}],["삭제",async()=>{
          if(busy||!confirm("이 메모를 삭제할까요?"))return;
          await mutate(()=>db.from("kmt_class_memos").delete().eq("id",row.id).select("id").single());
        }]]){const button=document.createElement("button");button.type="button";button.textContent=label;button.onclick=handler;actions.append(button)}
        article.append(date,content,actions);list.append(article);
      }
      message.textContent=rows.length?"":"등록된 메모가 없습니다.";
    }catch(error){message.textContent="메모 조회 실패: "+error.message}
  }
  async function mutate(action){
    if(busy)return;busy=true;$("classMemoSave").disabled=true;message.textContent="저장 중...";
    try{const {error}=await action();if(error)throw error;reset();await load()}
    catch(error){message.textContent="메모 저장 실패: "+error.message}
    finally{busy=false;$("classMemoSave").disabled=false}
  }
  document.querySelectorAll("[data-class-memos]").forEach(button=>button.onclick=()=>{reset();dialog.showModal();load()});
  $("classMemoClose").onclick=()=>dialog.close();$("classMemoReset").onclick=()=>{if(!busy)reset()};
  form.onsubmit=event=>{
    event.preventDefault();const content=clean($("classMemoContent").value);if(!content){message.textContent="내용을 입력해 주세요.";return}
    const payload={memo_date:$("classMemoDate").value,content},id=editingId;
    mutate(()=>id?db.from("kmt_class_memos").update(payload).eq("id",id).select("id").single():db.from("kmt_class_memos").insert(payload).select("id").single());
  };
})();

$("parentNameSearch").oninput=renderStudents;
$("parentNameSearch").onfocus=()=>renderParentResults(visibleStudents());
$("parentNameSearch").onkeydown=event=>{if(event.key==="Escape")$("parentSearchResults").hidden=true};
$("loginButton").onclick=login;$("logoutButton").onclick=async()=>{await db.auth.signOut();location.reload()};$("viewToggle").onclick=()=>{state.attendedOnly=!state.attendedOnly;$("viewToggle").textContent=state.attendedOnly?"전체 명단 보기":"현재 도장 학생만";renderStudents()};$("trialButton").onclick=()=>{$("trialForm").reset();$("trialMessage").textContent="";$("trialDialog").showModal()};$("trialCancel").onclick=()=>$("trialDialog").close();$("trialForm").onsubmit=addTrial;
$("attendanceSortSelect").value=state.sortMode==="name"?"name":"period";$("attendanceSortSelect").onchange=e=>{state.sortMode=e.target.value;localStorage.setItem("kmt-attendance-sort",state.sortMode);renderStudents()};
db.auth.onAuthStateChange((_e,s)=>{if(s&&$("attendanceApp").hidden)setTimeout(boot,0)});boot();
