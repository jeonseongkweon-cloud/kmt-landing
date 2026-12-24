const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const students=Array.from({length:64},(_,i)=>({id:'s'+i,name:'예시'+i,student_code:'S'+i,photo_url:'/img/'+i+'.svg',enrollments:[{status:'재원',class_period_id:'p'}]}))
const now=new Date().toISOString(), period={id:'p',code:'OTHER',name:'기타'},session={id:'lesson',status:'open',session_date:new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())}
const tables={students,class_periods:[period],class_sessions:[session],star_categories:[{id:'c',name:'집중',code:'POSTURE',icon:'★'}],attendance:students.slice(1,21).map(s=>({id:'a'+s.id,student_id:s.id,session_id:'lesson',status:'present',checked_at:now,updated_at:now,attendance_date:session.session_date})),sms_outbox:[],star_events:[],kmt_star_monthly_adjustments:[]}
const calls=[],channels=[]
let done=0
window.sim={tables,calls,channels,emit:(t,data)=>channels.forEach(ch=>ch.handlers.forEach(([tab,f])=>{if(t===tab)f(data)})),status:s=>channels.forEach(ch=>ch.cb?.(s)),done:()=>done}
export function createClient(){return {
 auth:{getSession:async()=>({data:{session:{user:{email:'jeonseongkweon@gmail.com'}}}}),onAuthStateChange(){}},
 channel(){let c={handlers:[],on(e,o,f){this.handlers.push([o.table,f]);return this},subscribe(cb){this.cb=cb;channels.push(this);setTimeout(()=>cb?.('SUBSCRIBED'),40);return this}};return c},removeChannel(){},
 async rpc(t){calls.push(t);await sleep(150);
 if(t==='kmt_attendance_preview'){let a=tables.attendance.at(-1);return {data:{student:a.student_id,name:'예시0',attendance:a.id,targets:[{label:'보호자',suffix:'0000'}],checked:Date.now()/1000,message:'테스트',token:'test'}}}
 if(t==='kmt_attendance_confirm'){tables.sms_outbox.push({attendance_id:tables.attendance.at(-1).id,status:'pending'});return {data:1}}
 return {data:[]}},
 from(t){let filters={},cursor=0,cols='',op='read',payload,single=false
 return {select(x){cols=x;return this},eq(k,v){filters[k]=v;return this},gt(k,v){cursor=Number(v);return this},upsert(x){return this.insert(x)},like(){return this},neq(){return this},order(){return this},in(){return this},range(){return this},limit(){return this},single(){single=true;return this},maybeSingle(){return this.single()},insert(x){payload=x;op='insert';return this},update(x){payload=x;op='update';return this},delete(){op='delete';return this},
 async then(ok,fail){calls.push(t+':'+op);let delay=sim.delay||150;const old=op==="read"&&t==="attendance"&&sim.late?structuredClone(tables[t]):null;if(old){delay=950;sim.late=false};await sleep(delay);let rows=old||tables[t]||[]
 if(op!=='read'){
 if(sim.error)return ok({error:{message:'저장 실패'}})
 let a=Array.isArray(payload)?payload:[payload]
 if(op==='insert'){let added=a.map(v=>({id:crypto.randomUUID(),updated_at:new Date().toISOString(),awarded_at:new Date().toISOString(),amount:1,...v}));rows.push(...added);rows=added}
 if(op==='update'){rows=rows.filter(x=>x.id===filters.id);rows.forEach(x=>Object.assign(x,payload,{updated_at:new Date().toISOString()}))}
 if(op==='delete')tables[t]=rows.filter(x=>x.id!==filters.id)
 done=performance.now()
 }else if(t==='star_events'&&!filters.session_id&&cols.includes('amount'))rows=Array.from({length:Math.min(500,15424-cursor)},(_,i)=>({id:i+cursor+1,amount:1,student_id:'s'+(i%64)}))
 ok({data:structuredClone(single?rows[0]:rows)})
 }}}
}}
