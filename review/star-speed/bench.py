from playwright.sync_api import sync_playwright
from pathlib import Path
from urllib.parse import urlparse
import sys,json
root=Path(sys.argv[1])
def route(r):
 u=urlparse(r.request.url);f=root/u.path.lstrip('/')
 if u.hostname=='esm.sh':return r.fulfill(path='mock.js',headers={'Access-Control-Allow-Origin':'*'})
 if u.hostname!='mock.invalid':return r.abort()
 if f.is_dir():f=f/'index.html'
 if u.path.startswith('/img/'):return r.fulfill(content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"/>')
 if f.is_file():return r.fulfill(path=f)
 r.abort()
def test(room,w=1280):
 p=b.new_page(viewport={'width':w,'height':880})
 p.route('**/*',route);p.set_default_timeout(10000)
 p.on('pageerror',lambda e:print('ERR',e));p.goto('https://mock.invalid/class/'+room+'/')
 p.wait_for_function('document.querySelector("#studentGrid")?.children.length>0')
 e=p.evaluate
 print(room,'first',e('[Math.round(performance.now()),sim.calls.length,document.querySelector("#studentGrid").children.length]'),flush=True)
 if room=='attendance':
  p.wait_for_timeout(1050)
  e('''()=>{sim.calls.length=0;let s='[data-student="s0"]';let t=performance.now();window.res={};let check=()=>{let card=document.querySelector(s);if(card?.dataset.status==="present"){res.finish=performance.now()-t;res.after=performance.now()-sim.done();res.calls=sim.calls.slice();return}if(!res.busy&&card&&/처리 중|저장 중/.test(card.innerText))res.busy=performance.now()-t;requestAnimationFrame(check)};document.querySelector(s+" .p").click();requestAnimationFrame(check)}''')
  p.wait_for_function('res.finish');print(e('res'))
 else:
  p.wait_for_timeout(1000);print("settled",e("sim.calls.length"));e('sim.calls.length=0');p.wait_for_timeout(6200);print('idle',e('sim.calls'))
 return p
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=__import__('os').environ.get('CHROMIUM'),args=['--no-sandbox'])
 test('attendance').close();test('star').close()
