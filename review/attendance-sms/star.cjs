const fs=require('fs'),assert=require('node:assert/strict');
const star=fs.readFileSync(require('path').resolve(__dirname,'../../class/star/star.js'),'utf8');
const state={attendance:[],events:[],category:{id:'star'},session:{id:'lesson',status:'open'},voice:{},localAwardPending:0};
const ignore=()=>{},renderStudents=ignore,updateMonthlyStars=ignore,showBurst=ignore,highlightStudent=ignore,playStarSound=ignore,advancedRewardText=ignore,toast=ignore,playAttendanceSound=ignore,speakShort=ignore,usesMobileStarControls=ignore,awardAdvancedBadges=ignore,syncSparkAward=async()=>{},localDate=()=>'', $=()=>({}),setTimeout=ignore;
let allowed=false,writes=[],confirm=()=>allowed;
const db={from:t=>({insert(row){writes.push(t);return {select(){return {single:async()=>({data:{...row,awarded_at:new Date().toISOString(),id:'x'}})}}}}})};
const functions=star.slice(star.indexOf("function latestAttendanceFor"),star.indexOf("function currentRoomEvents"))+star.slice(star.indexOf('async function markAttendanceFromStar'),star.indexOf('async function awardByVoice'))+star.split('\n').find(l=>l.startsWith('async function award(s,'));
eval(functions);
(async()=>{
 const student={id:'mock',name:'가상학생'};
 await markAttendanceFromStar(student);assert.deepEqual(writes,[]);
 allowed=true;await markAttendanceFromStar(student);await markAttendanceFromStar(student);
 await award(student);assert.deepEqual(writes,['attendance','star_events']);assert.equal(eventsFor('mock').length,1);
 state.attendance[0].checked_out_at=new Date().toISOString();assert.equal(eventsFor('mock').length,0)
 console.log('PASS STAR voice cancel, confirm, repeat, STAR award, checkout filter')
})()
