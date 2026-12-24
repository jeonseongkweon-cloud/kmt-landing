exec(open("bench.py").read().split('with sync_playwright()')[0].replace("path='mock.js'","path='regress.js'").replace(" if u.hostname!='mock.invalid'",''' if u.hostname=='cdn.jsdelivr.net':return r.fulfill(content_type='application/javascript',body='(()=>{'+Path('regress.js').read_text().replace("export function createClient","function createClient").replace("jeonseongkweon@gmail.com","class-admin@ipma.kr")+";window.supabase={createClient}})()")
 if u.hostname!='mock.invalid' '''))
errs=[]
def page(name,width=1280):
 p=b.new_page(viewport={'width':width,'height':850});p.set_default_timeout(6500);p.route('**/*',route)
 p.on('pageerror',lambda e:errs.append(str(e)));p.on('dialog',lambda d:d.accept());p.goto('https://mock.invalid/class/'+name+'/')
 return p
def click(p,selector):
 p.eval_on_selector(selector,"b=>b.click()")
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=__import__('os').environ.get('CHROMIUM'),args=['--no-sandbox'])
 p=page('attendance')
 c='[data-student="s0"]'
 p.wait_for_selector(c);p.wait_for_timeout(850)
 e=p.evaluate
 e('sim.calls.length=0')
 for item in [' img',' strong','']:click(p,c+item)
 assert e('sim.calls.length===0')
 e('sim.error=true;sim.delay=300')
 click(p,c+' .p');assert p.locator(c).get_attribute('data-status')=='waiting'
 p.wait_for_timeout(350);assert p.locator(c).get_attribute('data-status')=='waiting'
 e('sim.error=false;sim.delay=150');p.wait_for_timeout(750)
 e('sim.calls.length=0')
 e('''()=>{const el=document.querySelector('[data-student="s0"] .p');el.click();el.click()}''')
 p.wait_for_selector(c+' .sms-open');assert e('sim.calls.filter(x=>x==="attendance:insert").length')==1
 assert not e('sim.calls.some(x=>x.includes("confirm"))')
 click(p,c+' .sms-open');p.wait_for_selector('.sms-review[open]');assert '0000' in p.locator('.sms-review').inner_text()
 p.keyboard.press('Escape');p.wait_for_timeout(280)
 assert not e('sim.calls.includes("kmt_attendance_confirm")')
 click(p,c+' .sms-open');p.wait_for_selector('.sms-review[open]');click(p,'.sms-review .sms-open');p.wait_for_timeout(440)
 assert e('sim.calls.filter(x=>x==="kmt_attendance_confirm").length')==1
 assert '발송 대기' in p.locator(c).inner_text()
 for key,status in [('o','checked_out'),('o','present'),('a','absent'),('w','waiting')]:
  click(p,c+' .'+key);p.wait_for_function('document.querySelector(\'[data-student="s0"]\').dataset.status==="'+status+'"')
 e('sim.late=true;sim.emit("attendance",{})');p.wait_for_timeout(380)
 click(p,c+' .p');p.wait_for_timeout(1060)
 assert p.locator(c).get_attribute('data-status')=='present'
 print("PASS stale snapshot rejected")
 print('PASS attendance photo, delayed error, double, preview close / confirm, checkout return, absent, clear')
 p.close()
 for width in (390,1280):
  p=page('star',width);e=p.evaluate
  p.wait_for_selector('[data-star]');p.wait_for_timeout(800)
  assert not p.locator('#growthPanel,#voiceStatus,#voiceStarButton,#voiceChoiceDialog').count()
  assert e('sim.calls.includes("kmt_star_room_totals")')
  e('window.keep=document.querySelector(\'[data-student="s2"] img\')')
  click(p,'[data-star="s1"]')
  if width>500:click(p,'#awardSelectedButton')
  p.wait_for_timeout(800)
  assert e('sim.tables.star_events.length===1')
  assert e('document.querySelector("#totalStars").textContent==="1"')
  assert e('keep===document.querySelector(\'[data-student="s2"] img\')')
  click(p,'[data-undo="s1"]');p.wait_for_timeout(550)
  assert e('sim.tables.star_events.length===0')
  click(p,'#awardAllButton');p.wait_for_timeout(1050)
  assert e('sim.tables.star_events.length===20')
  assert e('document.querySelector("#totalStars").textContent==="20"')
  print('PASS STAR',width,'award, reuse photo, undo, all')
  e('''()=>{sim.calls.length=0;const a=sim.tables.attendance[0];a.status='absent';for(let i=0;i<3;i++)sim.emit("attendance",{eventType:"UPDATE",commit_timestamp:"test",new:a})}''')
  p.wait_for_timeout(600)
  assert not p.locator('[data-star="s1"]').count()
  assert e('sim.calls.filter(x=>x==="attendance:read").length')==1
  e('''()=>{sim.status("CHANNEL_ERROR");sim.tables.attendance[0].status="present";sim.status("SUBSCRIBED")}''')
  p.wait_for_timeout(900);assert p.locator('[data-star="s1"]').count()==1
  print('PASS events dedupe and reconnect')
  if width>500:
   e('sim.calls.length=0;sim.status("CHANNEL_ERROR")')
   p.wait_for_timeout(5450)
   assert e('sim.calls.includes("attendance:read")')
   e('sim.status("SUBSCRIBED")')
   print("PASS fallback on disconnect")
   click(p,'#systemMenuButton');click(p,'[data-control-tool="timer"]');p.wait_for_timeout(2400)
   frame=p.frame_locator('#controlCenterFrame')
   assert frame.locator('[data-tab="timer"]').count()
   print('PASS tool iframe timer')
   click(p,'#controlCenterClose');click(p,'[data-control-tool="game"]');p.wait_for_timeout(11500)
   print('LUCKY',frame.locator('#luckyStatus').all_text_contents());assert '지급 완료' in frame.locator('#luckyStatus').inner_text()
  p.close()
 for n in ('admin','voice'):
  p=page(n);p.wait_for_timeout(900);print(n,p.url,p.locator('body').inner_text()[:60]);p.close()
 print('ERRORS',errs);assert not errs
