from playwright.sync_api import sync_playwright
from pathlib import Path
import re
root=Path(__file__).resolve().parents[2]/'class/attendance'
html=re.sub('<script.*?</script>','',(root/'index.html').read_text(),flags=re.S)
js=(root/'attendance.js').read_text().split('\n',1)[1]
js=js[:js.index('db.auth.onAuthStateChange')]
mock="""
window.KMT_ATTENDANCE_CONFIG={timezone:'Asia/Seoul'};
const createClient=()=>window.mock;
let writes=0,confirms=0,records=[],outbox=[];
const photo='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 90"><rect width="80" height="90" fill="#cbe2ff"/><circle cx="40" cy="33" r="18" fill="#376192"/><circle cx="40" cy="90" r="34" fill="#376192"/></svg>');
window.mock={from(t){let patch;return {update(v){patch=v;return this},insert(v){patch=v;return this},eq(){return this},select(){return this},order(){return {data:records}},in(){return {data:outbox}},single(){writes++;records=[{...records[0],...patch,id:'a'}];return {data:records[0]}}}},
rpc(n){if(n.endsWith('preview'))return {data:{name:'김예시',student:'s',attendance:'a',checked:new Date(records[0].checked_at)/1000,photo,targets:[{label:'보호자 A',suffix:'0000'}],message:'김예시 학생이 '+localTime(records[0].checked_at)+' 계명태권도에 도착했습니다.',token:'one'}};
confirms++;outbox=[{attendance_id:'a',status:'pending'}];return {data:1}}};
window.SpeechRecognition=class {};
"""
setup="""
state.students=[{id:'s',name:'김예시',photo_url:photo}];state.session={id:'test',status:'open'};
$('attendanceApp').hidden=$('classScreen').hidden=false;$('periodScreen').hidden=true;
window.check=()=>[writes,confirms,records[0]?.status,!!records[0]?.checked_out_at];
window.refresh=loadAttendance;
window.voice=()=>{initAttendanceVoice();return state.voice.recognition.onresult({results:[[{transcript:'김예시 출석'}]]})};
window.changeStatus=async st=>{outbox[0].status=st;await loadAttendance()};
renderStudents();
"""
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=__import__('os').environ.get('CHROMIUM'),args=['--no-sandbox'])
 for width in (1060,390):
  p=b.new_page(viewport={'width':width,'height':810},device_scale_factor=1.5)
  p.set_default_timeout(3000)
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   name=r.request.url.split('/')[-1].split('?')[0]
   if name=='index.html':r.fulfill(body=html,content_type='text/html')
   elif (root/name).is_file() and name.endswith('.css'):r.fulfill(body=(root/name).read_text(),content_type='text/css')
   else:r.abort()
  p.route('**/*',route);p.goto('https://mock.invalid/index.html')
  p.add_script_tag(content=mock+js+setup)
  print(errors)
  if width>500:p.locator('.student-main img').click()
  p.locator('.student-main strong').click();p.locator('.student-main').click()
  assert p.evaluate('check()')[:2]==[0,0]
  p.once('dialog',lambda d:d.dismiss());p.evaluate('voice()')
  assert p.evaluate('check()')[:2]==[0,0]
  p.evaluate('''()=>{const button=document.querySelector(".quick-actions .p");button.click();button.click()}''')
  p.wait_for_timeout(1220)
  assert p.evaluate('check()')[:3]==[1,0,'present']
  p.evaluate('refresh()')
  assert p.evaluate('check()')[:2]==[1,0]
  if width>500:p.locator('.student-card').screenshot(path='card.png')
  p.locator('.student-card .sms-open').click()
  p.locator('.sms-review').screenshot(path='review'+str(width)+'.png')
  p.keyboard.press("Escape")
  assert p.evaluate('check()')[:2]==[1,0]
  p.locator('.student-card .sms-open').click();p.locator('.sms-review .sms-open').click()
  p.wait_for_function("check()[1]===1")
  assert p.evaluate('check()')[:2]==[1,1]
  for k,v in [('pending','발송 대기'),('failed','실패'),('cancelled','취소'),('sending','회수 불가'),('sent','발송 완료')]:
   p.evaluate('changeStatus("'+k+'")');assert v in p.locator('.sms-state').inner_text()
  p.locator('.quick-actions .o').click();assert p.evaluate('check()')[3]
  assert '회수 불가' in p.locator('.sms-state').inner_text()
  p.evaluate("()=>{records=[];outbox=[];return refresh()}")
  p.once('dialog',lambda d:d.accept());p.evaluate('voice()')
  assert p.evaluate('check()')[:3]==[3,1,'present']
  assert not errors,errors
  print('PASS',width,'card, voice reject, double press, refresh, modal, status, checkout')
 b.close()
