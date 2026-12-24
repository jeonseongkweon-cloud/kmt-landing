import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SINGLE_OWNER_EMAIL="class-admin@ipma.kr";
const isSingleOwner=session=>String(session?.user?.email||"").trim().toLowerCase()===SINGLE_OWNER_EMAIL;

const cfg=window.KMT_ATTENDANCE_CONFIG;
const db=createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{global:{headers:{"X-Client-Info":"kmt-"+(localStorage.kmtDevice||(localStorage.kmtDevice=crypto.randomUUID()))}},auth:{persistSession:true,detectSessionInUrl:true,flowType:"pkce"}});
const $=id=>document.getElementById(id);
const state={periods:[],students:[],session:null,records:[],smsRows:[],period:null,attendedOnly:false,sortMode:localStorage.getItem("kmt-attendance-sort")||"period",realtimeChannel:null,realtimeTimer:null,voice:{recognition:null,listening:false}};
const statusText={present:"출석",late:"출석",absent:"결석",cancelled:"미처리",checked_out:"귀가"};

function clean(v){return v==null?"":String(v).trim()}
function voiceAliases(s){return (s?.kmt_student_voice_aliases||[]).map(a=>clean(a.alias)).filter(Boolean)}
function voiceNameKey(v){return clean(v).replace(/\s/g,"")}
function escapeHtml(v){return clean(v).replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]))}
function localDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:cfg.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}
function localTime(value=new Date()){return new Intl.DateTimeFormat("ko-KR",{timeZone:cfg.timezone,hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(value))}
function recordFor(id){return state.records.filter(r=>r.student_id===id).sort((a,b)=>new Date(b.checked_at)-new Date(a.checked_at))[0]}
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
  finally{box.remove();button.disabled=false;reviewing=false;await loadAttendance()}
}
function toast(msg){const el=$("toast");el.textContent=msg;el.classList.add("show");clearTimeout(window.__toast);window.__toast=setTimeout(()=>el.classList.remove("show"),1800)}
function setSaving(text){$("saveStatus").textContent=text}
function playAttendanceSuccessSound(){try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const ctx=window.__kmtAttendanceAudio||(window.__kmtAttendanceAudio=new C());if(ctx.state==="suspended")ctx.resume();const now=ctx.currentTime;[[660,0],[990,.1]].forEach(([f,d],i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type=i?"triangle":"sine";o.frequency.setValueAtTime(f,now+d);g.gain.setValueAtTime(.0001,now+d);g.gain.exponentialRampToValueAtTime(i===1?.12:.1,now+d+.015);g.gain.exponentialRampToValueAtTime(.0001,now+d+.25);o.connect(g).connect(ctx.destination);o.start(now+d);o.stop(now+d+.27)})}catch(e){console.warn("[ATTENDANCE SOUND]",e)}}
function speakAttendance(text){if(!("speechSynthesis"in window))return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang="ko-KR";u.rate=1.14;u.pitch=1.15;u.volume=1;const voices=speechSynthesis.getVoices();u.voice=voices.find(v=>/ko-KR/i.test(v.lang))||null;speechSynthesis.speak(u)}
function showAttendanceSuccess(student){const card=document.querySelector(`.student-card[data-student="${student.id}"]`);if(card){card.classList.remove("attendance-success");void card.offsetWidth;card.classList.add("attendance-success");setTimeout(()=>card.classList.remove("attendance-success"),900)}const old=$("attendanceSuccessFlash");old.innerHTML=`<span>✓</span><strong>${escapeHtml(student.name)}</strong><small>출석 완료!</small>`;old.hidden=false;clearTimeout(window.__attendanceSuccess);window.__attendanceSuccess=setTimeout(()=>old.hidden=true,1150);playAttendanceSuccessSound();speakAttendance(`${student.name} 출석 완료!`)}
function setAttendanceVoiceState(listening,label="계명아",help="눌러서 말하기"){state.voice.listening=listening;const button=$("attendanceVoiceRemote");if(!button)return;button.classList.toggle("listening",listening);button.querySelector("strong").textContent=label;button.querySelector("small").textContent=help}
function initAttendanceVoice(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR)return false;if(state.voice.recognition)return true;const r=new SR();r.lang="ko-KR";r.continuous=false;r.interimResults=false;r.maxAlternatives=3;r.onstart=()=>setAttendanceVoiceState(true,"듣고 있어요","이름과 출석을 말해 주세요");r.onend=()=>setAttendanceVoiceState(false);r.onerror=e=>{if(e.error==="not-allowed"||e.error==="service-not-allowed")toast("Chrome 주소창의 마이크 권한을 허용해 주세요.");else if(e.error!=="no-speech"&&e.error!=="aborted")toast(`음성인식 오류: ${e.error}`)};r.onresult=async e=>{const text=clean(e.results?.[0]?.[0]?.transcript).replace(/[.!?。]/g,"");if(!/출석|왔어|왔어요|도착|왔다/.test(text)){toast("예: 김우리 출석이라고 말씀해 주세요.");return}const compact=text.replace(/\s/g,"");let hits=state.students.filter(s=>compact.includes(voiceNameKey(s.name)));if(!hits.length)hits=state.students.filter(s=>voiceAliases(s).some(alias=>compact.includes(voiceNameKey(alias))));if(hits.length!==1){toast(hits.length?"학생 이름을 한 명만 말씀해 주세요.":"학생 이름을 찾지 못했습니다.");return}setAttendanceVoiceState(true,"처리 중","잠시만 기다려 주세요");if(confirm(hits[0].name+" 학생의 출석을 등록할까요? 문자는 발송되지 않습니다."))await markStudent(hits[0],"present")};state.voice.recognition=r;return true}
function toggleAttendanceVoice(){if(!state.session){toast("통합 출석판을 먼저 열어 주세요.");return}if(state.voice.listening){try{state.voice.recognition?.stop()}catch{};return}if(!initAttendanceVoice()){toast("이 브라우저는 음성인식을 지원하지 않습니다.");return}try{state.voice.recognition.start()}catch{toast("마이크를 다시 눌러 주세요.")}}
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
  $("loginScreen").hidden=true;
  $("attendanceApp").hidden=false;
  startClock();
  await loadPeriods();
}

async function loadPeriods(){
  const [pRes,sRes]=await Promise.all([
    db.from("class_periods").select("id,code,name,start_time,end_time,sort_order").eq("is_active",true).order("sort_order"),
    db.from("students").select("id,student_code,name,photo_url,guardians(name,phone,sms_enabled),enrollments(class_period_id,class_label_raw,training_days,status),kmt_student_voice_aliases(id,alias,alias_key)").order("student_code")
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
function sortedStudents(){return [...state.students].sort((a,b)=>attendanceStatusRank(a)-attendanceStatusRank(b)||(state.sortMode==="name"?a.name.localeCompare(b.name,"ko"):periodOrder(a)-periodOrder(b)||a.name.localeCompare(b.name,"ko")))}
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

async function loadAttendance(){
  const {data,error}=await db.from("attendance").select("*").eq("attendance_date",localDate()).order("checked_at");
  if(error){toast(error.message);return}state.records=data||[];const ids=state.records.map(r=>r.id);if(ids.length){const q=await db.from("sms_outbox").select("attendance_id,status").in("attendance_id",ids);state.smsRows=q.error?null:q.data||[]}else state.smsRows=[];renderStudents();renderTrials();updateStats();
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
  const grid=$("studentGrid");grid.innerHTML="";const list=visibleStudents();$("emptyMessage").hidden=list.length>0;renderParentResults(list);
  list.forEach(s=>{const r=recordFor(s.id),status=displayStatus(r);const card=document.createElement("article");card.className="student-card";card.dataset.status=status||"waiting";card.dataset.student=s.id;const photo=clean(s.photo_url),days=trainingDaysText(s);card.innerHTML=`<div class="student-main">${photo?`<img class="photo" src="${escapeHtml(photo)}" alt="">`:`<div class="photo photo-fallback">${escapeHtml(s.name.slice(0,2))}</div>`}<strong>${escapeHtml(s.name)}</strong>${days?`<span>${escapeHtml(days)}</span>`:""}<span class="status-pill">${status?statusText[status]:"미처리"}${r&&status?` · ${localTime(status==="checked_out"?r.checked_out_at:r.checked_at)}`:""}</span></div><div class="quick-actions"><button class="p" data-action="present">출석</button><button class="o" data-action="checked_out">귀가</button><button class="a" data-action="absent">결석</button><button class="w" data-action="cancelled">미선택</button></div>`;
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
    card.querySelectorAll("[data-action]").forEach(btn=>btn.onclick=()=>markStudent(s,btn.dataset.action));grid.appendChild(card)});
}

const savingStudents=new Set();
let lastPresent=0;
async function markStudent(student,status){
  const key=student.id;
  if(savingStudents.has(key))return;
  if(status==="present"&&Date.now()-lastPresent<480){toast("학생을 확인하고 출석을 다시 눌러 주세요.");return}
  if(status==="present")lastPresent=Date.now();
  savingStudents.add(key);
  try{await saveStudent(student,status)}
  finally{savingStudents.delete(key)}
}
async function saveStudent(student,status){
  if(state.session.status==="closed"){toast("종료된 수업입니다. 먼저 수업을 다시 열어주세요.");return}
  const old=recordFor(student.id),current=displayStatus(old);
  if(status==="cancelled"){
    if(!old||!current){toast(`${student.name} · 이미 미선택 상태입니다.`);return}
    const result=await db.from("attendance").update({status:"cancelled",checked_out_at:null,points_awarded:0}).eq("id",old.id).select().single();
    if(result.error){toast(result.error.message);return}
    await loadAttendance();setSaving("저장 완료");toast(`${student.name} · 미선택으로 복귀`);setTimeout(()=>setSaving("Supabase 자동저장"),700);return
  }
  if(status==="present"&&["present","late"].includes(current))return;
  if(status==="absent"&&current==="absent"){
    const result=await db.from("attendance").update({status:"cancelled",checked_out_at:null,points_awarded:0}).eq("id",old.id).select().single();if(result.error){toast(result.error.message);return}await loadAttendance();toast(`${student.name} · ${statusText[status]} 취소`);return
  }
  if(status==="checked_out"){
    if(current==="checked_out"){const result=await db.from("attendance").update({checked_out_at:null}).eq("id",old.id).select().single();if(result.error){toast(result.error.message);return}await loadAttendance();toast(`${student.name} · 귀가 취소 · 출석 복귀`);return}
    if(!old||!["present","late"].includes(old.status)){toast("먼저 출석 처리해 주세요.");return}
    const result=await db.from("attendance").update({checked_out_at:new Date().toISOString()}).eq("id",old.id).select().single();
    if(result.error){toast(result.error.message);return}await loadAttendance();toast(`${student.name} · 귀가`);return;
  }
  setSaving(`${student.name} 저장 중...`);const payload={session_id:old?.session_id||state.session.id,student_id:student.id,attendance_date:localDate(),status,checked_at:new Date().toISOString(),checked_out_at:null,points_awarded:status==="present"?1:0};
  let result;if(old)result=await db.from("attendance").update(payload).eq("id",old.id).eq("updated_at",old.updated_at).select().single();else result=await db.from("attendance").insert(payload).select().single();
  if(result.error){toast(result.error.message);setSaving("저장 오류");return}
  const i=state.records.findIndex(r=>r.id===result.data.id);if(i>=0)state.records[i]=result.data;else state.records.push(result.data);await loadAttendance();setSaving("저장 완료");toast(`${student.name} · ${statusText[status]}`);if(status==="present")showAttendanceSuccess(student);setTimeout(()=>setSaving("Supabase 자동저장"),900);
}

function stopRealtime(){
  if(state.realtimeTimer){clearTimeout(state.realtimeTimer);state.realtimeTimer=null}
  if(state.realtimeChannel){db.removeChannel(state.realtimeChannel);state.realtimeChannel=null}
}
function scheduleRealtimeRefresh(){
  clearTimeout(state.realtimeTimer);
  state.realtimeTimer=setTimeout(async()=>{
    if(!state.session)return;
    await loadAttendance();
    setSaving("LIVE 동기화");
    setTimeout(()=>{if(state.session)setSaving("Supabase 자동저장 · LIVE")},700);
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
  stopRealtime();
  if(!state.session)return;
  const sid=state.session.id,today=localDate();
  state.realtimeChannel=db.channel(`kmt-attendance-live-${today}`)
    .on("postgres_changes",{event:"*",schema:"public",table:"attendance",filter:`attendance_date=eq.${today}`},scheduleRealtimeRefresh)
    .on("postgres_changes",{event:"*",schema:"public",table:"sms_outbox"},scheduleRealtimeRefresh)
    .on("postgres_changes",{event:"UPDATE",schema:"public",table:"class_sessions",filter:`id=eq.${sid}`},async()=>{await syncSessionState();scheduleRealtimeRefresh()})
    .subscribe(status=>{
      if(status==="SUBSCRIBED")setSaving("Supabase 자동저장 · LIVE");
      else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT")setSaving("LIVE 재연결 중");
    });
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
$("attendanceVoiceRemote").onclick=toggleAttendanceVoice;
$("attendanceSortSelect").value=state.sortMode==="name"?"name":"period";$("attendanceSortSelect").onchange=e=>{state.sortMode=e.target.value;localStorage.setItem("kmt-attendance-sort",state.sortMode);renderStudents()};
db.auth.onAuthStateChange((_e,s)=>{if(s&&$("attendanceApp").hidden)setTimeout(boot,0)});boot();
