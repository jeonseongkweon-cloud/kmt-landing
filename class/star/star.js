import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { syncSparkRoster, syncSparkAward, syncSparkUndo } from "./spark-connector.js?v=102";

const SINGLE_OWNER_EMAIL="jeonseongkweon@gmail.com";
const isSingleOwner=session=>String(session?.user?.email||"").trim().toLowerCase()===SINGLE_OWNER_EMAIL;
const cfg=window.KMT_STAR_CONFIG,db=createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{global:{headers:{"X-Client-Info":"kmt-"+(localStorage.kmtDevice||(localStorage.kmtDevice=crypto.randomUUID()))}},auth:{persistSession:true,detectSessionInUrl:true,flowType:"pkce"}}),$=id=>document.getElementById(id);
const MOBILE_STAR_QUERY="(max-width:760px), (max-width:1024px) and (pointer:coarse)";
const mobileStarStyle=document.createElement("style");
mobileStarStyle.textContent=`
  .mobile-monthly-adjustment { display: none; }
  @media ${MOBILE_STAR_QUERY} {
    #studentGrid .monthly-star { pointer-events: none; }
    #studentGrid .mobile-monthly-adjustment {
      display: block;
      grid-column: 1 / -1;
      margin: 4px auto;
      min-height: 32px;
      padding: 4px 8px;
      border: 1px solid var(--line);
      border-radius: 6px;
      background: var(--panel2);
      color: var(--text);
      font-size: 12px;
    }
    #starBurst, #missionClearEffect, #leaderChangeEffect,
    .lwv2-drone, .lwv2-sky, .lwv2-particle, .lwv2-overlay,
    .live-drone-wrap, .live-drone-spark, .live-surprise-comet {
      display: none !important;
    }
    #starScreen #studentGrid .student,
    #starScreen #studentGrid .student *,
    #starScreen #studentGrid .student::before,
    #starScreen #studentGrid .student::after,
    #starScreen #studentGrid .student *::before,
    #starScreen #studentGrid .student *::after,
    #toast {
      animation: none !important;
      transition: none !important;
    }
    #starScreen #studentGrid .student .student-line h2::after,
    #starScreen #studentGrid .student .star-item::after {
      content: none !important;
    }
    #starScreen #studentGrid .student .star-main {
      transform: none !important;
    }
  }
`;
document.head.appendChild(mobileStarStyle);

const NOTICE_ICONS={focus:"🥋",notice:"📢",personal:"🔔",item:"🎒",event:"📅",praise:"⭐"};
const state={periods:[],students:[],session:null,period:null,categories:[],category:null,attendance:[],events:[],praises:[],champions:[],notices:[],selectedIds:new Set(),mobileSort:localStorage.getItem("kmt-star-mobile-sort")||"stars",realtimeChannel:null,monthlyStars:null,monthlyKey:"",monthlyAdjustments:null,monthlyAdjustmentKey:"",monthlyAdjustmentStudent:null,monthlyAdjustmentBusy:false,localAwardPending:0,leaderId:null,leaderReady:false};
const praisePresets=["오늘 인사가 아주 좋았어요.","친구를 도와줬어요.","끝까지 포기하지 않았어요.","수업에 집중했어요."];
const clean=v=>v==null?"":String(v).trim(),escapeHtml=v=>clean(v).replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const categoryDisplayName=category=>category?.code==="CARE"?"인성별":category?.code==="KICK"?"효도별":clean(category?.name);
const dateFormatter=new Intl.DateTimeFormat("en-CA",{timeZone:cfg.timezone,year:"numeric",month:"2-digit",day:"2-digit"});
function localDate(){return dateFormatter.format(new Date())}
// Cumulative display uses all original events and all monthly adjustments; UNDO rows are absent.
// Keep existing monthly identifiers/DOM hooks to preserve integrations.
function monthlyBounds(){
  const month=localDate().slice(0,7),[year,number]=month.split("-").map(Number);
  const next=new Date(Date.UTC(year,number,1)).toISOString().slice(0,7);
  return {month,start:`${month}-01T00:00:00+09:00`,end:`${next}-01T00:00:00+09:00`};
}
let totalsVersion=0,totalsTimer,readingTotals=false;
function scheduleTotals(delay=350){
  totalsVersion++;
  clearTimeout(totalsTimer);
  totalsTimer=setTimeout(loadMonthlyView,delay);
}
async function loadMonthlyView(){
  if(document.hidden)return;
  if(readingTotals||state.localAwardPending||state.monthlyAdjustmentBusy){scheduleTotals(700);return}
  readingTotals=true;
  const version=totalsVersion,month=monthlyBounds().month;
  try{
    const {data,error}=await db.rpc("kmt_star_room_totals");
    if(error||!Array.isArray(data))throw error||Error("누적 STAR 응답 오류");
    if(version!==totalsVersion||state.localAwardPending||state.monthlyAdjustmentBusy||month!==monthlyBounds().month){
      scheduleTotals();return;
    }
    const stars=new Map(),adjustments=new Map(),current=new Map();
    for(const row of data){
      const id=String(row.student_id);
      stars.set(id,Number(row.stars));adjustments.set(id,Number(row.adjustments));current.set(id,Number(row.current_adjustment));
    }
    Object.assign(state,{monthlyKey:month,monthlyAdjustmentKey:month,monthlyStars:stars,monthlyAdjustments:adjustments,currentMonthAdjustments:current});
    updateTotalsDisplay();
  }catch(e){
    state.monthlyStars=null;updateTotalsDisplay();console.warn("누적 STAR 조회 실패",e.message);
    scheduleTotals(30000);
  }finally{readingTotals=false}
}
function updateTotalsDisplay(){
  const ready=monthlyReady();
  for(const el of $("studentGrid").querySelectorAll(".monthly-star")){
    const id=el.closest("[data-student]").dataset.student;
    const label="⭐ "+(ready?monthlyDisplay(id).toLocaleString("ko-KR"):"—");
    if(el.textContent!==label)el.textContent=label;
    el.setAttribute("aria-label","전체 누적 STAR "+(ready?monthlyDisplay(id):"조회 중")+"개");
  }
}
function monthlyRaw(id){return state.monthlyStars?.get(String(id))||0}
function monthlyAdjustment(id){return state.monthlyAdjustments?.get(String(id))||0}
function monthlyDisplay(id){return Math.max(0,monthlyRaw(id)+monthlyAdjustment(id))}
function monthlyReady(){const month=monthlyBounds().month;return state.monthlyKey===month&&state.monthlyAdjustmentKey===month&&state.monthlyStars!==null&&state.monthlyAdjustments!==null}
function openMonthlyAdjustment(student){
  if(!monthlyReady()){toast("전체 누적 STAR를 불러온 뒤 다시 시도해 주세요.");return}
  state.monthlyAdjustmentStudent=student;
  const raw=monthlyRaw(student.id),adjustment=monthlyAdjustment(student.id);
  $("monthlyAdjustmentTitle").textContent=`${student.name} · 전체 누적 STAR`;
  $("monthlyAdjustmentRaw").textContent=raw.toLocaleString("ko-KR");
  $("monthlyAdjustmentDelta").textContent=adjustment.toLocaleString("ko-KR");
  $("monthlyAdjustmentCurrent").textContent=monthlyDisplay(student.id).toLocaleString("ko-KR");
  $("monthlyAdjustmentTarget").value=String(monthlyDisplay(student.id));
  $("monthlyAdjustmentError").textContent="";
  $("monthlyAdjustmentDialog").showModal();
}
async function saveMonthlyAdjustment(target){
  const student=state.monthlyAdjustmentStudent,month=monthlyBounds().month;
  if(!student||state.monthlyAdjustmentBusy||!monthlyReady())return;
  const value=String(target).trim(),number=Number(value),raw=monthlyRaw(student.id);
  if(!/^(0|[1-9][0-9]*)$/.test(value)||!Number.isSafeInteger(number)||number>2147483647||!Number.isSafeInteger(number-raw)||number-raw< -2147483648){
    $("monthlyAdjustmentError").textContent="0 이상의 정수를 입력해 주세요.";return;
  }
  state.monthlyAdjustmentBusy=true;$("monthlyAdjustmentApply").disabled=true;$("monthlyAdjustmentRestore").disabled=true;
  try{
    const {data:{user},error:authError}=await db.auth.getUser();if(authError||!user)throw authError||new Error("관리자 로그인을 확인해 주세요.");
    // Replace only this month's correction; preserve every historical correction.
    const previous=state.currentMonthAdjustments?.get(String(student.id))||0;
    const adjustment=number-raw-monthlyAdjustment(student.id)+previous;
    if(!Number.isSafeInteger(adjustment)||adjustment< -2147483648||adjustment>2147483647)throw new Error("보정값 범위를 초과했습니다.");
    const {data,error}=await db.from("kmt_star_monthly_adjustments")
      .upsert({student_id:student.id,year_month:month,adjustment,updated_at:new Date().toISOString(),updated_by:user.id},{onConflict:"student_id,year_month"})
      .select("student_id,year_month,adjustment").single();
    if(error)throw error;
    scheduleTotals();if(state.monthlyAdjustmentKey===data.year_month){state.monthlyAdjustments.set(String(student.id),monthlyAdjustment(student.id)-previous+Number(data.adjustment));state.currentMonthAdjustments.set(String(student.id),Number(data.adjustment));renderStudents()}
    $("monthlyAdjustmentDialog").close();toast(`${student.name} 전체 누적 STAR ${number}개로 보정했습니다.`);
  }catch(error){$("monthlyAdjustmentError").textContent=error?.message||"보정값을 저장하지 못했습니다."}
  finally{state.monthlyAdjustmentBusy=false;$("monthlyAdjustmentApply").disabled=false;$("monthlyAdjustmentRestore").disabled=false}
}
function updateMonthlyStars(rows,delta){
  scheduleTotals(650);
  if(!state.monthlyStars||state.monthlyKey!==monthlyBounds().month)return;
  for(const row of rows){
    const id=String(row.student_id);state.monthlyStars.set(id,Math.max(0,(state.monthlyStars.get(id)||0)+delta*Number(row.amount||1)));
  }
}
function localTime(v=new Date()){return new Intl.DateTimeFormat("ko-KR",{timeZone:cfg.timezone,hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(v))}
function toast(m){$("toast").textContent=m;$("toast").classList.add("show");clearTimeout(window.__t);window.__t=setTimeout(()=>$("toast").classList.remove("show"),1600)}
function enrollment(s){return Array.isArray(s.enrollments)?(s.enrollments[0]||{}):(s.enrollments||{})}
function rosterFor(p){return state.students.filter(s=>enrollment(s).class_period_id===p.id)}
let attendanceSource,eventSource,latestRows,roomRows,byStudent;
function indexRoom(){
  if(attendanceSource===state.attendance&&eventSource===state.events)return;
  attendanceSource=state.attendance;eventSource=state.events;
  latestRows=new Map();roomRows=[];byStudent=new Map();
  for(const row of state.attendance){
    const old=latestRows.get(row.student_id);
    if(!old||Date.parse(row.checked_at)>Date.parse(old.checked_at))latestRows.set(row.student_id,row);
  }
  for(const row of state.events){
    const start=currentAttendanceStart(row.student_id),at=Date.parse(row.awarded_at);
    if(!start||(Number.isFinite(at)&&at<start))continue;
    roomRows.push(row);
    if(!byStudent.has(row.student_id))byStudent.set(row.student_id,[]);
    byStudent.get(row.student_id).push(row);
  }
}
function currentAttendanceStart(id){
  const row=latestRows.get(id);
  return row&&!row.checked_out_at&&["present","late"].includes(row.status)?Date.parse(row.checked_at):0;
}
function attendedStudents(){indexRoom();return state.students.filter(s=>currentAttendanceStart(s.id))}
function eventsFor(id){indexRoom();return byStudent.get(id)||[]}
function currentRoomEvents(){indexRoom();return roomRows}
function categoryCount(id,cat){return eventsFor(id).filter(e=>e.category_id===cat).length}
const LEADER_CHANGE_AUDIO="../../assets/star-effects/leader-change.wav";
let leaderChangeAudio=null,leaderChangeAudioPrimed=false;
function getLeaderChangeAudio(){
  if(!leaderChangeAudio){leaderChangeAudio=new Audio(LEADER_CHANGE_AUDIO);leaderChangeAudio.preload="auto";leaderChangeAudio.volume=1}
  return leaderChangeAudio
}
function primeLeaderChangeAudio(){
  if(leaderChangeAudioPrimed)return;const audio=getLeaderChangeAudio();
  try{audio.volume=0;const promise=audio.play();if(promise?.then)promise.then(()=>{audio.pause();audio.currentTime=0;audio.volume=1;leaderChangeAudioPrimed=true}).catch(()=>{audio.volume=1})}catch{audio.volume=1}
}
function playLeaderChangeSound(){
  try{const audio=getLeaderChangeAudio();audio.pause();audio.currentTime=0;audio.volume=1;const promise=audio.play();if(promise?.catch)promise.catch(e=>console.warn("[LEADER CHANGE WAV]",e))}catch(e){console.warn("[LEADER CHANGE WAV]",e)}
}

const STAR_ROOM_ENTRY_AUDIO="../../assets/star-effects/star-room-entry.mp3";
let starRoomEntryAudio=null;
function playStarRoomEntrySound(){
  try{const audio=starRoomEntryAudio||(starRoomEntryAudio=new Audio(STAR_ROOM_ENTRY_AUDIO));audio.preload="auto";audio.volume=1;audio.currentTime=0;const promise=audio.play();if(promise?.catch)promise.catch(()=>{})}catch(e){console.warn("[STAR ROOM ENTRY MP3]",e)}
}

const ALL_STAR_CHEER_AUDIO="../../assets/star-effects/all-star-cheer.mp3";
let allStarCheerAudio=null,allStarCheerAudioPrimed=false;
function getAllStarCheerAudio(){
  if(!allStarCheerAudio){allStarCheerAudio=new Audio(ALL_STAR_CHEER_AUDIO);allStarCheerAudio.preload="auto";allStarCheerAudio.volume=1}
  return allStarCheerAudio
}
function primeAllStarCheerAudio(){
  if(allStarCheerAudioPrimed)return;const audio=getAllStarCheerAudio();
  try{audio.volume=0;const promise=audio.play();if(promise?.then)promise.then(()=>{audio.pause();audio.currentTime=0;audio.volume=1;allStarCheerAudioPrimed=true}).catch(()=>{audio.volume=1})}catch{audio.volume=1}
}
function playAllStarCheerSound(){
  try{const audio=getAllStarCheerAudio();audio.pause();audio.currentTime=0;audio.volume=1;const promise=audio.play();if(promise?.catch)promise.catch(e=>console.warn("[ALL STAR CHEER MP3]",e))}catch(e){console.warn("[ALL STAR CHEER MP3]",e)}
}
function ensureStarAudioReady(){
  try{
    const C=window.AudioContext||window.webkitAudioContext;if(!C)return null;
    const ctx=window.__kmtStarAudio||(window.__kmtStarAudio=new C());
    if(ctx.state==="suspended")ctx.resume().catch(()=>{});
    return ctx;
  }catch(e){console.warn("[STAR AUDIO READY]",e);return null}
}
function unlockStarAudio(){
  const ctx=ensureStarAudioReady();
  if(ctx){try{const o=ctx.createOscillator(),g=ctx.createGain(),n=ctx.currentTime;g.gain.setValueAtTime(.00001,n);o.connect(g).connect(ctx.destination);o.start(n);o.stop(n+.01)}catch{}}
  primeLeaderChangeAudio();
  primeAllStarCheerAudio();
}
function playStarSound(){
  try{const ctx=ensureStarAudioReady();if(!ctx)return;
    const now=ctx.currentTime;[[740,0],[988,.06],[1318,.12]].forEach(([f,d],i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(.0001,now+d);g.gain.exponentialRampToValueAtTime(i===2?.08:.05,now+d+.012);g.gain.exponentialRampToValueAtTime(.0001,now+d+.16);o.connect(g).connect(ctx.destination);o.start(now+d);o.stop(now+d+.18)})}catch(e){console.warn("[STAR SOUND]",e)}
}
function speakShort(text){
  if(!("speechSynthesis"in window))return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang="ko-KR";u.rate=1.16;u.pitch=1.2;u.volume=.9;
  const voices=speechSynthesis.getVoices();u.voice=voices.find(v=>/ko-KR/i.test(v.lang))||null;speechSynthesis.speak(u);
}
function highlightStudent(student,{arrive=false}={}){
  if(!arrive&&usesMobileStarControls())return;
  requestAnimationFrame(()=>{const card=document.querySelector(`[data-student="${student.id}"]`);if(!card)return;card.classList.remove("award-hit","award-arrive");void card.offsetWidth;card.classList.add(arrive?"award-arrive":"award-hit");const main=card.querySelector(".star-main");if(main){const plus=document.createElement("span");plus.className="award-plus";plus.textContent=arrive?"어서 와!":"⭐ +1";main.appendChild(plus);setTimeout(()=>plus.remove(),1000)}setTimeout(()=>card.classList.remove("award-hit","award-arrive"),950)})
}
function noticeLabel(type){return {focus:"수련 미션",notice:"공지사항",personal:"개인 전달",item:"준비물",event:"행사/일정",praise:"칭찬"}[type]||"공지"}
async function loadNotices(){
  if(!state.period)return;const q=await db.from("kmt_class_notices").select("*").eq("notice_date",localDate()).eq("class_period_id",state.period.id).eq("is_active",true).order("created_at");
  if(q.error){console.warn("[NOTICES]",q.error.message);state.notices=[]}else state.notices=q.data||[];renderTicker();renderNoticeList();
}
function renderTicker(){
  const missions=state.notices.filter(n=>n.notice_type==="focus");
  const personals=state.notices.filter(n=>n.notice_type==="personal");
  const publics=state.notices.filter(n=>!["focus","personal"].includes(n.notice_type));
  renderInfoList("missionInfo",missions,"돌려차기 30회 · 바른 인사 · 성공하면 ⭐ +1");
  renderInfoList("noticeInfo",publics,"오늘 등록된 공지사항이 없습니다.");
  renderInfoList("personalInfo",personals,"오늘 등록된 개인 전달사항이 없습니다.");
}
function renderInfoList(id,items,fallback){
  const el=$(id);if(!el)return;
  if(el.__rotateTimer){clearInterval(el.__rotateTimer);el.__rotateTimer=null}
  el.classList.remove("rotating-info","single-info");
  el.innerHTML=items.length?items.map((n,i)=>`<div class="info-line ${i===0?"is-visible":""}">${escapeHtml(n.message)}</div>`).join(""):`<div class="info-empty is-visible">${escapeHtml(fallback)}</div>`;
  if(!["noticeInfo","personalInfo"].includes(id))return;
  if(items.length<2){el.classList.add("single-info");return}
  let index=0;const lines=[...el.querySelectorAll(".info-line")];
  el.classList.add("rotating-info");
  el.__rotateTimer=setInterval(()=>{
    const current=lines[index];
    const nextIndex=(index+1)%lines.length;
    const next=lines[nextIndex];
    current?.classList.remove("is-visible");
    next?.classList.add("is-visible");
    index=nextIndex;
  },7000)
}
function renderNoticeList(){
  const el=$("noticeList");if(!el)return;el.innerHTML=state.notices.length?state.notices.map(n=>`<div class="notice-row"><small>${NOTICE_ICONS[n.notice_type]||"📢"} ${escapeHtml(noticeLabel(n.notice_type))}</small><span>${escapeHtml(n.message)}</span><button data-notice-delete="${n.id}">삭제</button></div>`).join(""):'<p class="muted">등록된 공지가 없습니다.</p>';
  el.querySelectorAll("[data-notice-delete]").forEach(b=>b.onclick=()=>deleteNotice(b.dataset.noticeDelete));
}
async function addNotice(type,message){
  const payload={notice_date:localDate(),class_period_id:state.period.id,session_id:state.session?.id||null,notice_type:type,message:clean(message),is_active:true};
  const r=await db.from("kmt_class_notices").insert(payload).select().single();if(r.error)throw r.error;state.notices.push(r.data);renderTicker();renderNoticeList();
}
async function deleteNotice(id){const r=await db.from("kmt_class_notices").update({is_active:false}).eq("id",id);if(r.error){toast(r.error.message);return}state.notices=state.notices.filter(n=>n.id!==id);renderTicker();renderNoticeList()}


async function login(){const message=$("loginMessage");if(message)message.textContent="관장 계정 확인 화면으로 이동합니다...";const{error}=await db.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.href}});if(error&&message)message.textContent=error.message}
async function boot(){const{data:{session},error}=await db.auth.getSession();if(error){toast(`로그인 확인 실패: ${error.message}`);return}if(!session||!isSingleOwner(session)){$("app").hidden=true;$("loginScreen").hidden=false;return}if(!$("app").hidden)return;$("loginScreen").hidden=true;$("app").hidden=false;startClock();await loadBase();}
function startClock(){const tick=()=>{if(state.session&&(state.monthlyKey!==monthlyBounds().month||state.monthlyAdjustmentKey!==monthlyBounds().month))scheduleTotals();$("dateLabel").textContent=new Intl.DateTimeFormat("ko-KR",{timeZone:cfg.timezone,year:"numeric",month:"long",day:"numeric",weekday:"short"}).format(new Date());$("clockLabel").textContent=localTime()};tick();setInterval(tick,15000)}
async function loadBase(){const [p,s,c]=await Promise.all([db.from("class_periods").select("*").eq("is_active",true).order("sort_order"),db.from("students").select("id,student_code,name,photo_url,enrollments(class_period_id,status)").order("student_code"),db.from("star_categories").select("*").eq("is_active",true).order("sort_order")]);const error=p.error||s.error||c.error;if(error){toast(error.message);return}state.periods=p.data||[];state.students=(s.data||[]).filter(x=>enrollment(x).status==="재원");state.categories=c.data||[];state.category=state.categories.find(x=>x.code==="POSTURE")||state.categories[0]||null;await openIntegratedStarRoom()}
function integratedStarPeriod(){return state.periods.find(p=>clean(p.name).includes("기타")||clean(p.code).toUpperCase()==="ETC")||state.periods.at(-1)||state.periods[0]||null}
async function openIntegratedStarRoom(){const p=integratedStarPeriod();if(!p){$("periodScreen").hidden=false;$("starScreen").hidden=true;$("periodGrid").innerHTML='<div class="empty">활성 수업부가 없어 STAR ROOM을 열 수 없습니다.</div>';toast("활성 수업부를 확인해 주세요.");return}await openPeriod(p)}
function renderPeriods(){}
async function openPeriod(p){state.period=p;let {data,error}=await db.from("class_sessions").select("*").eq("session_date",localDate()).eq("class_period_id",p.id).maybeSingle();if(error){toast(error.message);return}if(!data){const created=await db.from("class_sessions").insert({session_date:localDate(),class_period_id:p.id,status:"open"}).select().single();if(created.error){toast(created.error.message);return}data=created.data}state.session=data;state.selectedIds.clear();state.category=state.categories.find(x=>x.code==="POSTURE")||state.categories[0]||null;if(!await loadRecords())return;
  $("periodScreen").hidden=true;$("starScreen").hidden=false;
  $("sessionDate").textContent=localDate();$("sessionTitle").textContent="오늘의 통합 STAR ROOM";
  $("sessionTitle").dataset.desktopTitle="오늘 ⭐ STAR ROOM";
  renderCategories();renderStudents();
  setTimeout(playStarRoomEntrySound,80);
  startRealtime();
  setTimeout(()=>{
    loadNotices();scheduleTotals(0);
    syncSparkRoster({db,students:state.students}).catch(e=>console.warn("[GLOBAL SPARK ROSTER]",e));
  },50);
}
function roomAttendance(){
  return db.from("attendance").select("id,session_id,student_id,status,checked_at,checked_out_at").eq("attendance_date",localDate());
}
function roomStars(){
  return db.from("star_events").select("id,session_id,student_id,category_id,awarded_at,amount").eq("session_id",state.session.id).order("awarded_at");
}
async function loadRecords(){
  const [a,e]=await Promise.all([roomAttendance(),roomStars()]);
  if(a.error||e.error){toast((a.error||e.error).message);return false}
  state.attendance=a.data||[];state.events=e.data||[];return true;
}
function renderCategories(){
  const primary=state.categories[0];if(!primary){$("categoryBar").innerHTML="";return}
  const preferred=["인사","자세","배려","정리","도전"],rank=c=>{const i=preferred.findIndex(v=>clean(c.name).includes(v));return i<0?preferred.length:i};
  const details=[...state.categories].sort((a,b)=>rank(a)-rank(b)||Number(a.sort_order||0)-Number(b.sort_order||0));
  $("categoryBar").innerHTML=`<button class="category praise-primary ${primary.id===state.category?.id?"active":""}" data-id="${primary.id}">⭐ 칭찬별</button><details class="category-more"><summary>더보기 ▾</summary><div class="category-more-list">${details.map(c=>`<button class="category ${c.id===state.category?.id?"active":""}" data-id="${c.id}">${c.icon} ${escapeHtml(categoryDisplayName(c))}</button>`).join("")}</div></details><label class="mobile-sort-control"><span>↕</span><select id="mobileSortSelect" aria-label="학생카드 정렬"><option value="stars">별순</option><option value="period">부별</option><option value="name">이름순</option><option value="attendance">출석순</option></select></label>`;
  const selectCategory=id=>{state.category=state.categories.find(c=>String(c.id)===String(id))||state.category;$("categoryName").textContent=`${state.category.icon||"⭐"} ${categoryDisplayName(state.category)} 선택됨`;$("categoryPickerButton").textContent=`${state.category.icon||"⭐"} ${categoryDisplayName(state.category)} ▼`;renderSelectionToolbar();renderCategories()};
  document.querySelectorAll("#categoryBar .category").forEach(b=>b.onclick=()=>selectCategory(b.dataset.id));
  const grid=$("categoryDialogGrid");if(grid){grid.innerHTML=details.map(c=>`<button type="button" class="${c.id===state.category?.id?"active":""}" data-category-choice="${c.id}">${c.icon||"⭐"} ${escapeHtml(categoryDisplayName(c))}${c.id===state.category?.id?" ✓":""}</button>`).join("");grid.querySelectorAll("[data-category-choice]").forEach(b=>b.onclick=()=>{selectCategory(b.dataset.categoryChoice);$("categoryDialog").close()})}
  if(state.category){$("categoryPickerButton").textContent=`${state.category.icon||"⭐"} ${categoryDisplayName(state.category)} ▼`;$("categoryName").textContent=`${state.category.icon||"⭐"} ${categoryDisplayName(state.category)} 선택됨`}
  const sortSelect=$("mobileSortSelect");sortSelect.value=["stars","period","name","attendance"].includes(state.mobileSort)?state.mobileSort:"stars";sortSelect.onchange=()=>{state.mobileSort=sortSelect.value;localStorage.setItem("kmt-star-mobile-sort",state.mobileSort);renderStudents()}
}
function scoreReachedAt(studentId){
  const rows=eventsFor(studentId);if(!rows.length)return Number.MAX_SAFE_INTEGER;const t=Date.parse(rows.at(-1).awarded_at||"");return Number.isFinite(t)?t:Number.MAX_SAFE_INTEGER
}
function sortedAttendedStudents(){
  const rows=attendedStudents().map((s,index)=>({s,index,count:eventsFor(s.id).length,reached:scoreReachedAt(s.id)}));
  const starSort=(a,b)=>b.count-a.count||a.reached-b.reached||a.index-b.index||a.s.name.localeCompare(b.s.name,"ko");
  const attendanceAt=studentId=>currentAttendanceStart(studentId)||Number.MAX_SAFE_INTEGER;
  if(!matchMedia("(max-width:760px), (max-width:1024px) and (pointer:coarse)").matches)return rows.sort((a,b)=>attendanceAt(a.s.id)-attendanceAt(b.s.id)||a.index-b.index).map(x=>x.s);
  const periodRank=student=>{const id=enrollment(student).class_period_id,index=state.periods.findIndex(p=>p.id===id);return index<0?Number.MAX_SAFE_INTEGER:index};
  const sorter=state.mobileSort==="period"?(a,b)=>periodRank(a.s)-periodRank(b.s)||a.s.name.localeCompare(b.s.name,"ko"):state.mobileSort==="name"?(a,b)=>a.s.name.localeCompare(b.s.name,"ko"):state.mobileSort==="attendance"?(a,b)=>attendanceAt(a.s.id)-attendanceAt(b.s.id)||a.s.name.localeCompare(b.s.name,"ko"):starSort;
  return rows.sort(sorter).map(x=>x.s)
}
function captureCardPositions(){const m=new Map();document.querySelectorAll("#studentGrid .student[data-student]").forEach(el=>m.set(el.dataset.student,el.getBoundingClientRect()));return m}
function animateCardMoves(before){requestAnimationFrame(()=>document.querySelectorAll("#studentGrid .student[data-student]").forEach(el=>{const prev=before.get(el.dataset.student);if(!prev)return;const now=el.getBoundingClientRect(),dx=prev.left-now.left,dy=prev.top-now.top;if(Math.abs(dx)<1&&Math.abs(dy)<1)return;el.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:"translate(0,0)"}],{duration:430,easing:"cubic-bezier(.2,.8,.2,1)"})}))}
function showLeaderChanged(student){
  const old=document.getElementById("leaderChangeEffect");if(old)old.remove();const layer=document.createElement("div");layer.id="leaderChangeEffect";layer.className="leader-change-effect";layer.innerHTML=`<div><span>👑</span><strong>새로운 1위!</strong><b>${escapeHtml(student.name)}</b></div>`;document.body.appendChild(layer);playLeaderChangeSound();setTimeout(()=>layer.classList.add("out"),1200);setTimeout(()=>layer.remove(),1800)
}
function usesMobileStarControls(){return matchMedia(MOBILE_STAR_QUERY).matches}
function gridColumns(count){if(count<=1)return 1;if(count<=4)return count;if(count<=7)return count;return 7}
function renderSelectionToolbar(){
  const count=state.selectedIds.size,label=state.category?categoryDisplayName(state.category):"STAR";
  if($("selectionCount"))$("selectionCount").textContent=`👥 ${count}명`;
  if($("clearSelectionButton"))$("clearSelectionButton").disabled=!count;
  if($("awardSelectedButton")){$("awardSelectedButton").disabled=!count;$("awardSelectedButton").textContent=count?`⭐ 선택 ${count}명에게 ${label} +1`:"학생을 선택하세요"}
}
function toggleStudentSelection(id){
  const key=String(id);if(state.selectedIds.has(key))state.selectedIds.delete(key);else state.selectedIds.add(key);renderStudents()
}
function renderStudents(){
  const mobile=usesMobileStarControls();
  const before=mobile?null:captureCardPositions(),list=sortedAttendedStudents(),maxScore=Math.max(0,...attendedStudents().map(s=>eventsFor(s.id).length)),leaders=new Set(maxScore>0?attendedStudents().filter(s=>eventsFor(s.id).length===maxScore).map(s=>String(s.id)):[]),leader=list.find(s=>leaders.has(String(s.id)))||null,previousLeader=state.leaderId;
  const presentIds=new Set(list.map(s=>String(s.id)));state.selectedIds.forEach(id=>{if(!presentIds.has(id))state.selectedIds.delete(id)});
  $("emptyMessage").hidden=!!list.length;$("totalStars").textContent=currentRoomEvents().length;
  const columns=gridColumns(list.length);$("studentGrid").dataset.count=list.length;$("studentGrid").style.setProperty("--grid-columns",columns);$("studentGrid").style.setProperty("--grid-rows",Math.max(1,Math.ceil(list.length/columns)));$("studentGrid").style.setProperty("--card-width",`${100/columns}%`);
  const grid=$("studentGrid"),existing=new Map([...grid.children].map(el=>[el.dataset.student,el]));
  list.forEach((s,index)=>{const count=eventsFor(s.id).length,photo=clean(s.photo_url),perfect=count>=cfg.perfectStar,isLeader=leaders.has(String(s.id)),selected=state.selectedIds.has(String(s.id));
    const key=JSON.stringify([count,perfect,isLeader,selected,photo,mobile,s.name]);
    let card=existing.get(String(s.id));existing.delete(String(s.id));
    if(card?.viewKey!==key){
      const template=document.createElement("template");
      template.innerHTML=`<article class="student ${perfect?"perfect":""} ${isLeader?"current-leader":""} ${selected?"selected":""}" data-student="${s.id}">${isLeader?'<div class="leader-badge" aria-label="현재 공동 1등">👑</div>':""}${selected?'<div class="selection-badge">✓</div>':""}<div class="star-main" data-star="${s.id}" role="button" tabindex="0" aria-pressed="${selected}">${photo?`<img decoding="async" class="photo" src="${escapeHtml(photo)}" alt="${escapeHtml(s.name)} 사진">`:`<div class="photo fallback">${escapeHtml(s.name.slice(0,2))}</div>`}<button class="undo card-undo" type="button" data-undo="${s.id}" aria-label="${escapeHtml(s.name)} 마지막 STAR 취소">↶</button><div class="student-line"><h2>${escapeHtml(s.name)}</h2><span class="monthly-star"${mobile?"":' role="button" tabindex="0"'} aria-label="전체 누적 STAR ${monthlyReady()?monthlyDisplay(s.id):"조회 중"}개">⭐ ${monthlyReady()?monthlyDisplay(s.id).toLocaleString("ko-KR"):"—"}</span><strong class="star-count">⭐${count}</strong></div></div><button class="mobile-monthly-adjustment" type="button" aria-label="${escapeHtml(s.name)} 전체 누적 STAR 보정">누적 보정</button></article>`;
      const next=template.content.firstElementChild;
      const image=card?.querySelector("img.photo");
      if(image&&image.getAttribute("src")===photo)next.querySelector("img.photo")?.replaceWith(image);
      card?.remove();card=next;card.viewKey=key;
    }
    if(grid.children[index]!==card)grid.insertBefore(card,grid.children[index]||null);
  });
  existing.forEach(card=>card.remove());
  updateTotalsDisplay();
  if(before)animateCardMoves(before);
  state.leaderId=leader&&eventsFor(leader.id).length>0?leader.id:null;
  if(!mobile&&state.leaderReady&&state.leaderId&&state.leaderId!==previousLeader){document.querySelector(`[data-student="${state.leaderId}"]`)?.classList.add("leader-changed");showLeaderChanged(leader)}
  state.leaderReady=true;
  document.querySelectorAll("[data-star]").forEach(b=>b.onclick=()=>{const student=state.students.find(s=>String(s.id)===String(b.dataset.star));if(usesMobileStarControls())award(student);else toggleStudentSelection(b.dataset.star)});document.querySelectorAll("[data-undo]").forEach(b=>b.onclick=e=>{e.stopPropagation();undo(state.students.find(s=>String(s.id)===String(b.dataset.undo)))});document.querySelectorAll(".monthly-star, .mobile-monthly-adjustment").forEach(button=>{
    button.onclick=event=>{
      if(button.classList.contains("monthly-star")&&usesMobileStarControls())return;
      event.stopPropagation();
      const studentId=button.closest("[data-student]").dataset.student;
      openMonthlyAdjustment(state.students.find(student=>String(student.id)===studentId));
    };
    if(button.classList.contains("monthly-star"))button.onkeydown=event=>{
      if(usesMobileStarControls()||(event.key!=="Enter"&&event.key!==" "))return;
      event.preventDefault();
      event.stopPropagation();
      button.click();
    };
  });renderSelectionToolbar()
}

async function awardAdvancedBadges(studentId){
  const {data,error}=await db.rpc("kmt_award_advanced_star_badges",{p_student_id:studentId,p_session_id:state.session.id});
  if(error){console.warn("[STAR ADVANCED BADGE]",error.message);return []}
  return data||[];
}
function categoryLeader(categoryId){
  const list=attendedStudents().map(s=>({s,n:categoryCount(s.id,categoryId)})).sort((a,b)=>b.n-a.n||a.s.name.localeCompare(b.s.name,"ko"));
  return list[0]?.n>0?list[0]:null;
}
function advancedRewardText(student,total,newBadges){
  const leaders=state.categories.map(c=>({c,lead:categoryLeader(c.id)})).filter(x=>x.lead?.s.id===student.id&&x.lead.n>0);
  const leaderText=leaders.length?` · 현재 ${leaders.slice(0,2).map(x=>championTitle(x.c)).join("·")}`:"";
  const badgeText=newBadges.length?` · 새 배지 ${newBadges.join("·")}`:"";
  return `${total>=cfg.perfectStar?"PERFECT STAR!":`오늘 ⭐${total}`}${leaderText}${badgeText}`;
}

async function awardAll(){
  const students=attendedStudents();
  if(!state.category){toast("STAR 카테고리를 먼저 선택해 주세요.");return}
  if(state.session.status==="closed"||state.session.session_date!==localDate()){toast("종료된 수업입니다.");return}
  if(!students.length){toast("현재 STAR ROOM에 출석 중인 학생이 없습니다.");return}
  const label=categoryDisplayName(state.category)||"별";
  if(!confirm(`현재 출석학생 ${students.length}명 모두에게 ${label} +1을 지급합니다.`))return;
  const button=$("awardAllButton"),category=state.category;
  button.disabled=true;state.localAwardPending++;$("saveStatus").textContent=`전체 ${students.length}명 저장 중...`;
  try{
    const payload=students.map(s=>({session_id:state.session.id,student_id:s.id,category_id:category.id}));
    const {data,error}=await db.from("star_events").insert(payload).select();
    if(error){toast(`전체 STAR 저장 실패: ${error.message}`);return}
    const rows=data||[];state.events=state.events.concat(rows);updateMonthlyStars(rows,1);renderStudents();
    const mobile=usesMobileStarControls();
    if(mobile){toast(`⭐ ${students.length}명 모두에게 ${label} +1!`)}
    await Promise.allSettled(rows.map(event=>{
      const student=students.find(s=>String(s.id)===String(event.student_id));
      return student?syncSparkAward({db,student,category,event}):Promise.resolve({skipped:true,reason:"STUDENT_NOT_FOUND"});
    })).then(results=>results.forEach(result=>{if(result.status==="rejected")console.warn("[GLOBAL SPARK AWARD ALL]",result.reason)}));
    await Promise.allSettled(students.map(s=>awardAdvancedBadges(s.id)));

    students.forEach((s,i)=>setTimeout(()=>highlightStudent(s),Math.min(i,6)*70));
    playStarSound();playAllStarCheerSound();
    speakShort(`전체 ${label} 하나!`);
    $("saveStatus").textContent=`전체 ${students.length}명 ${label} +1 완료`;
    if(!mobile)toast(`⭐ ${students.length}명 모두에게 ${label} +1!`);
    setTimeout(()=>$("saveStatus").textContent="Supabase 자동저장 · LIVE",1400);
  }finally{state.localAwardPending=Math.max(0,state.localAwardPending-1);button.disabled=false}
}

async function awardSelected(){
  if(!state.category){toast("STAR 종류를 먼저 선택해 주세요.");return}
  if(state.session.status==="closed"||state.session.session_date!==localDate()){toast("종료된 수업입니다.");return}
  const students=attendedStudents().filter(s=>state.selectedIds.has(String(s.id)));if(!students.length){toast("학생을 먼저 선택해 주세요.");return}
  const category=state.category,label=categoryDisplayName(category)||"별",button=$("awardSelectedButton");button.disabled=true;state.localAwardPending++;$("saveStatus").textContent=`선택 ${students.length}명 저장 중...`;
  try{
    const payload=students.map(s=>({session_id:state.session.id,student_id:s.id,category_id:category.id})),{data,error}=await db.from("star_events").insert(payload).select();
    if(error){toast(`선택 STAR 저장 실패: ${error.message}`);return}
    const rows=data||[];state.events=state.events.concat(rows);updateMonthlyStars(rows,1);renderStudents();
    await Promise.allSettled(rows.map(event=>{const student=students.find(s=>String(s.id)===String(event.student_id));return student?syncSparkAward({db,student,category,event}):Promise.resolve({skipped:true})}));
    await Promise.allSettled(students.map(s=>awardAdvancedBadges(s.id)));
    state.selectedIds.clear();renderStudents();students.forEach(s=>highlightStudent(s));playStarSound();
    $("saveStatus").textContent=`선택 ${students.length}명 ${label} +1 완료`;toast(`⭐ 선택 ${students.length}명에게 ${label} +1!`);setTimeout(()=>$("saveStatus").textContent="Supabase 자동저장 · LIVE",1400)
  }finally{state.localAwardPending=Math.max(0,state.localAwardPending-1);renderSelectionToolbar()}
}

async function award(s){if(!state.category){toast("STAR 카테고리를 먼저 선택해 주세요.");return}if(state.session.status==="closed"||state.session.session_date!==localDate()){toast("종료된 수업입니다.");return}$("saveStatus").textContent=`${s.name} 저장 중...`;const category=state.category;state.localAwardPending++;try{const {data,error}=await db.from("star_events").insert({session_id:state.session.id,student_id:s.id,category_id:category.id}).select().single();if(error){toast(error.message);return}state.events=state.events.concat(data);updateMonthlyStars([data],1);renderStudents();syncSparkAward({db,student:s,category,event:data}).then(result=>{if(result?.ok)console.info("[GLOBAL SPARK AWARD]",result)}).catch(e=>console.warn("[GLOBAL SPARK AWARD]",e));const total=eventsFor(s.id).length;const mobile=usesMobileStarControls();if(mobile){toast(`${s.name} ⭐ +1`)}const newBadges=await awardAdvancedBadges(s.id);showBurst(s,category,total,newBadges);highlightStudent(s);playStarSound();$("saveStatus").textContent=advancedRewardText(s,total,newBadges);setTimeout(()=>$("saveStatus").textContent="Supabase 자동저장",900)}finally{state.localAwardPending=Math.max(0,state.localAwardPending-1)}}
function incomingStarEvents(beforeIds,rows=state.events){
  return (rows||[]).filter(e=>!beforeIds.has(String(e.id))).sort((a,b)=>new Date(a.awarded_at||0)-new Date(b.awarded_at||0));
}
function playIncomingStarFeedback(rows){
  if(!rows?.length||state.localAwardPending>0)return;
  rows.forEach((event,index)=>setTimeout(()=>{
    const student=state.students.find(s=>String(s.id)===String(event.student_id));
    const category=state.categories.find(c=>String(c.id)===String(event.category_id))||state.category;
    if(!student)return;
    const total=eventsFor(student.id).length;
    highlightStudent(student);playStarSound();
    if(category)showBurst(student,category,total,[]);
    if(usesMobileStarControls())toast(`${student.name} ⭐ +1`);
    $("saveStatus").textContent="다른 기기 STAR 수신 · LIVE";
    setTimeout(()=>$("saveStatus").textContent="Supabase 자동저장 · LIVE",1000);
  },index*220));
}
let socketReady=false,refreshTimer,fallbackTimer,refreshBusy=false,revision=0;
const dirty=new Set(),seen=new Set();
function requestSync(kind="all",payload){
  const row=payload?.new;
  if(payload?.eventType==="INSERT"&&kind==="stars"&&row?.id&&state.events.some(e=>e.id===row.id))return;
  if(payload?.commit_timestamp){
    const key=[kind,payload.eventType,payload.commit_timestamp,row?.id||payload.old?.id].join("/");
    if(seen.has(key))return;
    seen.add(key);if(seen.size>250)seen.delete(seen.values().next().value);
  }
  if(kind==="all"){dirty.add("attendance");dirty.add("stars")}else dirty.add(kind);
  revision++;
  clearTimeout(refreshTimer);refreshTimer=setTimeout(flushSync,160);
}
async function flushSync(){
  if(!dirty.size||document.hidden||refreshBusy)return;
  if(state.localAwardPending){refreshTimer=setTimeout(flushSync,250);return}
  refreshBusy=true;
  const start=revision,local=totalsVersion,readA=dirty.has("attendance"),readE=dirty.has("stars");
  dirty.clear();
  try{
    const [a,e]=await Promise.all([readA?roomAttendance():null,readE?roomStars():null]);
    if(start!==revision||local!==totalsVersion||state.localAwardPending){
      if(readA)dirty.add("attendance");if(readE)dirty.add("stars");return;
    }
    if(a?.error||e?.error)throw a?.error||e?.error;
    const incoming=e?incomingStarEvents(new Set(state.events.map(r=>String(r.id))),e.data):[];
    const changedA=a&&JSON.stringify(state.attendance)!==JSON.stringify(a.data);
    const changedE=e&&JSON.stringify(state.events)!==JSON.stringify(e.data);
    if(changedA)state.attendance=a.data;
    if(changedE)state.events=e.data;
    if(changedA||changedE){renderStudents();playIncomingStarFeedback(incoming)}
    if(changedE)scheduleTotals();
    if(socketReady){clearInterval(fallbackTimer);fallbackTimer=null}
  }catch(err){
    console.warn("LIVE",err.message);startFallback();
  }finally{
    refreshBusy=false;
    if(dirty.size){clearTimeout(refreshTimer);refreshTimer=setTimeout(flushSync,200)}
  }
}
async function syncSessionState(){
  const {data,error}=await db.from("class_sessions").select("id,status").eq("id",state.session.id).maybeSingle();
  if(!error&&data)state.session.status=data.status;
}
function startFallback(){
  if(!fallbackTimer)fallbackTimer=setInterval(()=>{if(!document.hidden)requestSync()},5000);
}
function startRealtime(){
  if(state.realtimeChannel)return;
  const recover=()=>{if(!document.hidden){requestSync();syncSessionState();scheduleTotals();loadNotices()}};
  let connected=false;
  startFallback();
  state.realtimeChannel=db.channel("kmt-room-"+state.session.id)
    .on("postgres_changes",{event:"*",schema:"public",table:"attendance"},p=>requestSync("attendance",p))
    .on("postgres_changes",{event:"*",schema:"public",table:"star_events"},p=>{
      if(p.new?.session_id&&p.new.session_id!==state.session.id){scheduleTotals();return}
      requestSync("stars",p);
      if(p.eventType!=="INSERT")scheduleTotals();
    })
    .on("postgres_changes",{event:"*",schema:"public",table:"kmt_class_notices"},()=>loadNotices())
    .subscribe(status=>{
      if(status==="SUBSCRIBED"){
        socketReady=true;
        clearInterval(fallbackTimer);fallbackTimer=null;
        if(connected)recover();else requestSync();
        connected=true;$("saveStatus").textContent="Supabase 자동저장 · LIVE";
      }else if(["CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(status)){
        socketReady=false;startFallback();$("saveStatus").textContent="LIVE 재연결 중";
      }
    });
  // Sessions and manual adjustments are not in the Realtime publication.
  setInterval(()=>{if(!document.hidden){syncSessionState();scheduleTotals(500);if(!socketReady)loadNotices()}},60000);
  window.addEventListener("online",recover);
  document.addEventListener("visibilitychange",recover);
}
function showBurst(s,c,total,newBadges=[]){
  if(usesMobileStarControls())return;
  $("burstIcon").textContent=total>=cfg.perfectStar?"🌟":(c.icon||"⭐");
  $("burstName").textContent=s.name;
  $("burstCategory").textContent=total>=cfg.perfectStar?"PERFECT STAR!":`${categoryDisplayName(c)} +1`;
  $("burstTotal").textContent=advancedRewardText(s,total,newBadges);
  const photo=$("burstPhoto"),fallback=$("burstPhotoFallback"),src=clean(s.photo_url);
  if(src){photo.src=src;photo.alt=`${s.name} 사진`;photo.hidden=false;fallback.hidden=true}
  else{photo.removeAttribute("src");photo.alt="";photo.hidden=true;fallback.textContent=s.name.slice(0,2);fallback.hidden=false}
  const layer=$("starBurst");layer.hidden=false;layer.classList.remove("star-award-replay");void layer.offsetWidth;layer.classList.add("star-award-replay");
  document.querySelector(".class-ticker")?.classList.add("star-priority");
  clearTimeout(window.__burst);window.__burst=setTimeout(()=>{layer.hidden=true;layer.classList.remove("star-award-replay");document.querySelector(".class-ticker")?.classList.remove("star-priority")},total>=cfg.perfectStar||newBadges.length?3200:2400)
}
async function undo(s){state.localAwardPending++;try{await undoLast(s)}finally{state.localAwardPending--}}
async function undoLast(s){const last=eventsFor(s.id).at(-1);if(!last){toast("되돌릴 STAR가 없습니다.");return}const {error}=await db.from("star_events").delete().eq("id",last.id);if(error){toast(error.message);return}state.events=state.events.filter(e=>e.id!==last.id);updateMonthlyStars([last],-1);syncSparkUndo({db,event:last}).catch(e=>console.warn("[GLOBAL SPARK UNDO]",e));renderStudents();toast(`${s.name} 마지막 STAR 입력을 취소했습니다.`)}
async function showDetail(s){
  const q=await db.from("praise_events").select("student_id,message,praised_at").eq("session_id",state.session.id).eq("student_id",s.id).order("praised_at");
  if(q.error){toast(q.error.message);return}
  state.praises=q.data||[];const rows=state.categories.filter(c=>categoryCount(s.id,c.id)).map(c=>`<div class="detail-row"><span>${c.icon} ${escapeHtml(categoryDisplayName(c))}</span><strong>${categoryCount(s.id,c.id)}</strong></div>`).join("");const praises=state.praises.filter(p=>p.student_id===s.id).map(p=>`<div class="detail-row"><span>👏 ${escapeHtml(p.message)}</span><small>${localTime(p.praised_at)}</small></div>`).join("");$("detailContent").innerHTML=`<h2>${escapeHtml(s.name)} · ⭐ × ${eventsFor(s.id).length}</h2>${rows||'<p class="muted">아직 받은 STAR가 없습니다.</p>'}<h3>오늘의 칭찬</h3>${praises||'<p class="muted">아직 칭찬 기록이 없습니다.</p>'}`;$("detailDialog").showModal()}
function showPraise(s){$("praiseStudentId").value=s.id;$("praiseTitle").textContent=`${s.name} 칭찬 기록`;$("praiseMessage").value="";$("praisePresets").innerHTML=praisePresets.map(x=>`<button type="button">${x}</button>`).join("");$("praisePresets").querySelectorAll("button").forEach(b=>b.onclick=()=>$("praiseMessage").value=b.textContent);$("praiseDialog").showModal()}
async function savePraise(e){e.preventDefault();const student_id=$("praiseStudentId").value,message=clean($("praiseMessage").value);const {data,error}=await db.from("praise_events").insert({session_id:state.session.id,student_id,message}).select().single();if(error){toast(error.message);return}state.praises.push(data);$("praiseDialog").close();toast("칭찬을 저장했습니다.")}
function championTitle(c){const map={GREETING:"인사왕",POSTURE:"집중왕",KICK:"발차기왕",CARE:"배려왕",CLEANUP:"정리왕",CHALLENGE:"도전왕",GAME:"게임왕",NEAT:"단정왕"};return map[c.code]||`${c.name} 왕`}
async function showChampions(){
  const q=await db.from("champions").select("*,star_categories(name,icon)").eq("session_id",state.session.id).order("selected_at");
  if(q.error){toast(q.error.message);return}
  state.champions=q.data||[];const students=attendedStudents(),top=[...students].sort((a,b)=>eventsFor(b.id).length-eventsFor(a.id).length)[0];$("championSuggestions").innerHTML=`<div class="suggestion"><strong>🏆 오늘의 챔피언</strong><select data-title="오늘의 챔피언"><option value="">학생 선택</option>${students.map(s=>`<option value="${s.id}" ${s.id===top?.id?"selected":""}>${escapeHtml(s.name)} · ⭐${eventsFor(s.id).length}</option>`).join("")}</select><button>저장</button></div>`+state.categories.map(c=>{const rank=[...students].sort((a,b)=>categoryCount(b.id,c.id)-categoryCount(a.id,c.id))[0],score=rank?categoryCount(rank.id,c.id):0;return `<div class="suggestion"><strong>${c.icon} ${championTitle(c)}</strong><select data-title="${championTitle(c)}" data-category="${c.id}"><option value="">학생 선택</option>${students.map(s=>`<option value="${s.id}" ${score&&s.id===rank.id?"selected":""}>${escapeHtml(s.name)} · ${categoryCount(s.id,c.id)}</option>`).join("")}</select><button>저장</button></div>`}).join("");$("championSuggestions").querySelectorAll("button").forEach(b=>b.onclick=()=>saveChampion(b.previousElementSibling));renderChampions();$("championDialog").showModal()}
async function saveChampion(sel){if(!sel.value){toast("학생을 선택해 주세요.");return}const payload={session_id:state.session.id,student_id:sel.value,title:sel.dataset.title,category_id:sel.dataset.category||null};const {data,error}=await db.from("champions").upsert(payload,{onConflict:"session_id,title"}).select("*,star_categories(name,icon)").single();if(error){toast(error.message);return}state.champions=state.champions.filter(c=>c.title!==data.title);state.champions.push(data);renderChampions();toast(`${data.title} 저장 완료`)}
function renderChampions(){$("championList").innerHTML=state.champions.length?state.champions.map(c=>{const s=state.students.find(x=>x.id===c.student_id);return `<div class="champion-row"><span>${c.star_categories?.icon||"🏆"} ${escapeHtml(c.title)}</span><strong>${escapeHtml(s?.name||"")}</strong><button data-delete="${c.id}">삭제</button></div>`}).join(""):'<p class="muted">아직 선정된 챔피언이 없습니다.</p>';document.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>deleteChampion(b.dataset.delete))}
async function deleteChampion(id){const {error}=await db.from("champions").delete().eq("id",id);if(error){toast(error.message);return}state.champions=state.champions.filter(c=>c.id!==id);renderChampions()}


$("awardAllButton").onclick=awardAll;
$("awardAllDialogButton").onclick=async()=>{$("categoryDialog").close();await awardAll()};
$("awardSelectedButton").onclick=awardSelected;
$("clearSelectionButton").onclick=()=>{state.selectedIds.clear();renderStudents()};
$("categoryPickerButton").onclick=()=>{$("categoryDialog").showModal()};
$("systemMenuButton").onclick=()=>{const menu=$("systemMenu"),open=menu.hidden;menu.hidden=!open;$("systemMenuButton").setAttribute("aria-expanded",String(open))};
$("noticeMenuButton").onclick=()=>{$("systemMenu").hidden=true;renderNoticeList();$("noticeDialog").showModal()};
$("noticeManageButton").onclick=()=>{renderNoticeList();$("noticeDialog").showModal()};
$("noticeForm").onsubmit=async e=>{e.preventDefault();try{await addNotice($("noticeType").value,$("noticeText").value);$("noticeText").value="";toast("전광판 공지를 추가했습니다.")}catch(err){toast(err.message)}};
["pointerdown","touchstart","keydown"].forEach(type=>document.addEventListener(type,unlockStarAudio,{once:true,passive:true}));
document.addEventListener("keydown",e=>{const card=e.target.closest?.("[data-star]");if(card&&(e.key==="Enter"||e.key===" ")){e.preventDefault();card.click()}});

$("monthlyAdjustmentForm").onsubmit=e=>{e.preventDefault();saveMonthlyAdjustment($("monthlyAdjustmentTarget").value)};
$("monthlyAdjustmentRestore").onclick=()=>{if(state.monthlyAdjustmentStudent)saveMonthlyAdjustment(String(monthlyRaw(state.monthlyAdjustmentStudent.id)))};
$("loginButton").onclick=login;$("logoutButton").onclick=async()=>{await db.auth.signOut();location.reload()};$("backButton").onclick=()=>{location.href="../attendance/"};$("praiseForm").onsubmit=savePraise;$("championButton").onclick=showChampions;document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());$("starBurst").onclick=()=>$("starBurst").hidden=true;db.auth.onAuthStateChange((_e,s)=>{if(s&&$("app").hidden)setTimeout(boot,0)});boot();
