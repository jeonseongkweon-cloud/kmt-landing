// STAR VISUAL COUNT v1.1 — show earned STARs as rows of five, up to 15 visible.
// The actual STAR total is preserved in data/ARIA/title. Display only is capped.
(() => {
  const grid = document.getElementById("studentGrid");
  if (!grid) return;

  const syncVisualStars = root => {
    const scope = root instanceof Element ? root : grid;
    const targets = scope.matches?.(".star-count") ? [scope] : [...scope.querySelectorAll?.(".star-count") || []];
    targets.forEach(el => {
      const raw = String(el.textContent || "").trim();
      const match = raw.match(/^⭐\s*(\d+)$/);
      if (!match) return;
      const count = Math.max(0, Number(match[1]) || 0);
      const visible = Math.min(count, 15);
      el.dataset.starCount = String(count);
      el.setAttribute("aria-label", `STAR ${count}개`);
      el.title = count > 15 ? `STAR ${count}개 · 화면에는 15개까지 표시` : `STAR ${count}개`;
      el.innerHTML = "";
      for (let start = 0; start < visible; start += 5) {
        const row = document.createElement("span");
        row.className = "star-row";
        row.textContent = "⭐".repeat(Math.min(5, visible - start));
        el.appendChild(row);
      }
    });
  };

  syncVisualStars(grid);
  new MutationObserver(mutations => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof Element) syncVisualStars(node);
      }
    }
  }).observe(grid, { childList: true, subtree: true });
})();

// PC STAR FIXED 7-COLUMN LAYOUT v1.1
(() => {
  const grid = document.getElementById("studentGrid");
  if (!grid) return;
  grid.dataset.layoutCols = "7";
  const style = document.createElement("style");
  style.id = "pcStarFixedSevenColumnV11";
  style.textContent = `@media (min-width:761px) and (pointer:fine){
    body:has(#starScreen:not([hidden])) header{grid-template-columns:auto minmax(0,1fr) auto auto!important;gap:10px!important;padding-top:7px!important;padding-bottom:7px!important}
    header .pc-star-toolbar{position:static!important;display:none!important;min-width:0!important;align-items:center!important;gap:7px!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important}
    body:has(#starScreen:not([hidden])) header .pc-star-toolbar{display:flex!important}
    header .pc-star-toolbar button{min-height:36px!important;height:36px!important;margin:0!important;padding:0 11px!important;border-radius:10px!important;white-space:nowrap!important}
    header .pc-star-toolbar .category-picker{min-width:0!important;font-size:15px!important}
    header .pc-star-toolbar .award-all{border-color:rgba(246,196,81,.5)!important;color:#ffe493!important}
    header .pc-star-toolbar>strong{min-width:58px!important;font-size:13px!important;white-space:nowrap!important}
    header .pc-star-toolbar #clearSelectionButton{font-size:13px!important}
    header .pc-star-toolbar .award-selected{min-width:0!important;font-size:14px!important}
    header .pc-star-toolbar .award-selected:disabled{display:none!important}
    header .pc-star-toolbar .award-selected:not(:disabled){display:inline-flex!important;align-items:center!important;justify-content:center!important}
    header .pc-star-toolbar #saveStatus{display:none!important}
    #classQuickShowButton{display:none!important}
    #starScreen>.class-head{display:none!important}
    main{padding-top:7px!important;padding-bottom:10px!important}
    .star-main-layout{min-height:calc(100vh - 75px)!important}
    .student-zone{display:flex!important;min-height:calc(100vh - 75px)!important}
    #studentGrid.student-grid{display:flex!important;flex-wrap:wrap!important;align-content:flex-start!important;justify-content:center!important;align-items:flex-start!important;gap:9px!important;width:100%!important;min-height:0!important;margin:0!important;padding:0!important;--card-gap:9px}
    #studentGrid.student-grid>.student{flex:0 0 calc((100% - (var(--grid-columns) - 1)*var(--card-gap))/var(--grid-columns))!important;width:auto!important;max-width:none!important;min-width:0!important;aspect-ratio:auto!important}
    #studentGrid.student-grid[data-count="1"],#studentGrid.student-grid[data-count="2"],#studentGrid.student-grid[data-count="3"],#studentGrid.student-grid[data-count="4"],#studentGrid.student-grid[data-count="5"],#studentGrid.student-grid[data-count="6"],#studentGrid.student-grid[data-count="7"]{align-content:center!important}
    #studentGrid.student-grid[data-count="1"]>.student{max-width:360px!important}
    #studentGrid.student-grid[data-count="2"]>.student{max-width:340px!important}
    #studentGrid.student-grid[data-count="3"]>.student{max-width:315px!important}
    #studentGrid.student-grid[data-count="4"]>.student{max-width:290px!important}
    #studentGrid.student-grid[data-count="5"]>.student{max-width:270px!important}
    #studentGrid.student-grid[data-count="6"]>.student{max-width:250px!important}
    #studentGrid.student-grid[data-count="7"]>.student{max-width:235px!important}
    #studentGrid.student-grid .photo{display:block!important;width:100%!important;height:auto!important;aspect-ratio:6/5!important;min-height:0!important;max-height:none!important;border-radius:14px!important;object-fit:cover!important;object-position:center 35%!important}
    #studentGrid.student-grid .star-main{padding:6px 6px 0!important}
    #studentGrid.student-grid .student-line{min-height:35px!important;padding:3px 2px!important}
  }`;
  document.head.appendChild(style);
})();

// CLASS QUICK SHOW MENU v1.0
(() => {
  const systemButton = document.getElementById("systemMenuButton");
  const header = systemButton?.parentElement;
  if (!systemButton || !header || document.getElementById("classQuickShowButton")) return;
  const style = document.createElement("style");
  style.id = "classQuickShowStyleV1";
  style.textContent = `.class-quick-show-button{width:44px;height:44px;padding:0;border:1px solid rgba(255,255,255,.16);border-radius:12px;background:#102b47;color:#ffe17a;font-size:23px;font-weight:1000;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 7px 22px rgba(0,0,0,.18)}.class-quick-show-button:hover{filter:brightness(1.12)}.class-quick-menu{position:fixed;z-index:1200;right:84px;top:68px;width:250px;padding:12px;border:1px solid rgba(246,196,81,.35);border-radius:16px;background:rgba(5,22,38,.98);box-shadow:0 20px 60px rgba(0,0,0,.5);backdrop-filter:blur(14px)}.class-quick-menu[hidden]{display:none!important}.class-quick-menu strong{display:block;margin:2px 4px 10px;color:#ffe799;font-size:14px}.class-quick-menu button{width:100%;min-height:52px;margin:5px 0;padding:10px 12px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:#123556;color:#fff;font-size:16px;font-weight:1000;cursor:pointer}.class-quick-menu button:hover{background:#18466f}.class-show-overlay{position:fixed;inset:0;z-index:5000;display:grid;place-items:center;padding:28px;background:radial-gradient(circle at center,rgba(20,62,100,.48),rgba(0,7,17,.88));backdrop-filter:blur(5px);animation:classOverlayIn .2s ease-out}.class-show-overlay[hidden]{display:none!important}.class-show-card{position:relative;width:min(920px,92vw);max-height:88vh;overflow:hidden;padding:28px 34px 30px;border:3px solid rgba(255,221,92,.86);border-radius:30px;background:linear-gradient(155deg,#0d2a47,#061526);box-shadow:0 0 0 6px rgba(255,255,255,.04),0 0 65px rgba(255,204,55,.32),0 28px 85px rgba(0,0,0,.58);text-align:center}.class-show-card h2{margin:0 0 10px;color:#ffe17a;font-size:clamp(30px,4vw,56px)}.class-show-countdown{position:absolute;right:22px;top:18px;min-width:52px;height:52px;padding:0 12px;border-radius:999px;display:grid;place-items:center;background:rgba(255,208,60,.14);border:1px solid rgba(255,224,118,.48);color:#ffe06b;font-size:24px;font-weight:1000}.class-mission-body{min-height:200px;display:grid;place-items:center;padding:18px 16px;font-size:clamp(28px,3.3vw,48px);line-height:1.45;font-weight:1000;color:#fff}.class-mission-body:empty::before{content:"오늘의 미션이 아직 입력되지 않았습니다.";color:#9db2c9;font-size:24px}@keyframes classOverlayIn{from{opacity:0;transform:scale(.97)}to{opacity:1;transform:none}}@media(max-width:760px){.class-quick-show-button{display:none!important}.class-quick-menu{display:none!important}}`;
  document.head.appendChild(style);
  const quickButton=document.createElement("button");quickButton.id="classQuickShowButton";quickButton.className="class-quick-show-button";quickButton.type="button";quickButton.title="오늘의 미션 빠른 보기";quickButton.setAttribute("aria-label","오늘의 미션 빠른 보기");quickButton.textContent="☰";quickButton.hidden=true;header.insertBefore(quickButton,systemButton);
  const menu=document.createElement("div");menu.id="classQuickShowMenu";menu.className="class-quick-menu";menu.hidden=true;menu.innerHTML=`<strong>수업 빠른 보기</strong><button type="button" data-quick-show="mission">🎯 오늘의 미션</button>`;document.body.appendChild(menu);
  const overlay=document.createElement("div");overlay.id="classShowOverlay";overlay.className="class-show-overlay";overlay.hidden=true;overlay.innerHTML=`<div class="class-show-card"><div class="class-show-countdown" id="classShowCountdown"></div><div id="classShowContent"></div></div>`;document.body.appendChild(overlay);
  let closeTimer=null,countdownTimer=null;
  const closeOverlay=()=>{clearTimeout(closeTimer);clearInterval(countdownTimer);overlay.hidden=true;document.getElementById("classShowContent").innerHTML=""};
  const openOverlay=(seconds,render)=>{closeOverlay();menu.hidden=true;const content=document.getElementById("classShowContent");render(content);overlay.hidden=false;let left=seconds;const counter=document.getElementById("classShowCountdown");counter.textContent=String(left);countdownTimer=setInterval(()=>{left-=1;counter.textContent=String(Math.max(0,left));if(left<=0)clearInterval(countdownTimer)},1000);closeTimer=setTimeout(closeOverlay,seconds*1000)};
  const showMission=()=>openOverlay(5,content=>{const source=document.getElementById("missionInfo");content.innerHTML=`<h2>🎯 오늘의 미션</h2><div class="class-mission-body"></div>`;const body=content.querySelector(".class-mission-body");if(source)body.innerHTML=source.innerHTML});
  quickButton.addEventListener("click",e=>{e.stopPropagation();menu.hidden=!menu.hidden});menu.addEventListener("click",e=>{const button=e.target.closest("[data-quick-show]");if(!button)return;if(button.dataset.quickShow==="mission")showMission()});overlay.addEventListener("click",closeOverlay);document.addEventListener("click",e=>{if(!menu.hidden&&!menu.contains(e.target)&&e.target!==quickButton)menu.hidden=true});
})();

// LIVE STAR BOARD v1.0 — PHASE 1
(() => {
  if(window.LIVE_WORLD_V2_ACTIVE)return;
  const grid=document.getElementById("studentGrid");
  const starScreen=document.getElementById("starScreen");
  if(!grid||!starScreen)return;
  const LIVE_EFFECT_CONFIG=Object.freeze({
    mode:"class",
    cardMin:5000,cardMax:10000,cardDuration:2200,
    leaderMin:8000,leaderMax:12000,leaderDuration:2500,
    screenSweepMin:30000,screenSweepMax:45000,screenSweepDuration:3000,
    levelUpDuration:6500,
    droneMin:30000,droneMax:50000,droneDuration:7200,
    cometMin:40000,cometMax:70000,cometDuration:2600,
    awardHitDuration:1000
  });
  window.LIVE_EFFECT_CONFIG=LIVE_EFFECT_CONFIG;
  const reduceMotion=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;if(reduceMotion)return;
  let lastCard=null,cardTimer=null,leaderTimer=null,screenTimer=null,effectBusy=false;
  const randomMs=(min,max)=>Math.floor(min+Math.random()*(max-min+1));
  const visible=()=>!document.hidden&&!starScreen.hidden;
  const cards=()=>[...grid.querySelectorAll(":scope > .student")].filter(card=>card.isConnected);
  const blocked=()=>effectBusy||document.hidden||starScreen.hidden||
    !document.getElementById("starBurst")?.hidden||
    !document.getElementById("classShowOverlay")?.hidden||
    !document.getElementById("systemMenu")?.hidden||!!document.querySelector("dialog[open]")||
    document.body.dataset.liveScenicBusy==="on";
  window.KMTLiveBoard={config:LIVE_EFFECT_CONFIG,isBlocked:blocked};
  const clearLiveClasses=card=>card?.classList.remove("live-gold-run","live-star-dance","live-card-pop","live-tilt","live-name-glow");
  const scheduleCardEvent=()=>{clearTimeout(cardTimer);cardTimer=setTimeout(runCardEvent,randomMs(LIVE_EFFECT_CONFIG.cardMin,LIVE_EFFECT_CONFIG.cardMax))};
  const runCardEvent=()=>{if(!visible()||blocked()){scheduleCardEvent();return}const list=cards();if(!list.length){scheduleCardEvent();return}let pool=list.filter(card=>card!==lastCard&&!card.classList.contains("current-leader"));if(!pool.length)pool=list.filter(card=>card!==lastCard);if(!pool.length)pool=list;const card=pool[Math.floor(Math.random()*pool.length)];const effects=["live-gold-run","live-star-dance","live-card-pop","live-tilt","live-name-glow"];const effect=effects[Math.floor(Math.random()*effects.length)];effectBusy=true;lastCard=card;clearLiveClasses(card);void card.offsetWidth;card.classList.add(effect);document.dispatchEvent(new CustomEvent("kmt:live-card",{detail:{studentId:card.dataset.student,effect}}));setTimeout(()=>{clearLiveClasses(card);effectBusy=false},LIVE_EFFECT_CONFIG.cardDuration);scheduleCardEvent()};
  const scheduleLeaderEvent=()=>{clearTimeout(leaderTimer);leaderTimer=setTimeout(runLeaderEvent,randomMs(LIVE_EFFECT_CONFIG.leaderMin,LIVE_EFFECT_CONFIG.leaderMax))};
  const runLeaderEvent=()=>{if(visible()&&!blocked()){const card=grid.querySelector(":scope > .student.current-leader");if(card){card.classList.remove("leader-live-event");void card.offsetWidth;card.classList.add("leader-live-event");document.dispatchEvent(new CustomEvent("kmt:live-leader"));setTimeout(()=>card.classList.remove("leader-live-event"),LIVE_EFFECT_CONFIG.leaderDuration)}}scheduleLeaderEvent()};
  const scheduleScreenSweep=()=>{clearTimeout(screenTimer);screenTimer=setTimeout(runScreenSweep,randomMs(LIVE_EFFECT_CONFIG.screenSweepMin,LIVE_EFFECT_CONFIG.screenSweepMax))};
  const runScreenSweep=()=>{if(visible()&&!blocked()&&!document.querySelector(".live-screen-sweep")){const sweep=document.createElement("div");sweep.className="live-screen-sweep";sweep.setAttribute("aria-hidden","true");document.body.appendChild(sweep);document.dispatchEvent(new CustomEvent("kmt:live-sweep"));setTimeout(()=>sweep.remove(),LIVE_EFFECT_CONFIG.screenSweepDuration)}scheduleScreenSweep()};
  new MutationObserver(mutations=>{for(const mutation of mutations){for(const node of mutation.addedNodes){if(!(node instanceof Element))continue;const plus=node.matches?.(".award-plus")?node:node.querySelector?.(".award-plus");if(!plus||!/⭐\s*\+1/.test(plus.textContent||""))continue;const card=plus.closest(".student");if(!card)continue;card.classList.remove("live-award-hit");void card.offsetWidth;card.classList.add("live-award-hit");setTimeout(()=>card.classList.remove("live-award-hit"),LIVE_EFFECT_CONFIG.awardHitDuration)}}}).observe(grid,{childList:true,subtree:true});
  grid.querySelectorAll(":scope > .student").forEach(clearLiveClasses);
  scheduleCardEvent();scheduleLeaderEvent();scheduleScreenSweep();
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){scheduleCardEvent();scheduleLeaderEvent();scheduleScreenSweep()}});
})();
