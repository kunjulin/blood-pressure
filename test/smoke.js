// 執行：node test/smoke.js（需要 Playwright）。以模擬的 Claude 環境測試，不會呼叫真正的辨識。
const {chromium,devices}=require('playwright'),assert=require('assert'),path=require('path');
const url='file://'+path.resolve(__dirname,'../index.html'),out=process.env.SHOTS;
// 1x1 JPEG，插入含 DateTimeOriginal 的 EXIF
function jpegWithExif(base,stamp){
  const t=Buffer.alloc(8+18+18+20);t.write('MM',0);t.writeUInt16BE(42,2);t.writeUInt32BE(8,4);
  t.writeUInt16BE(1,8);t.writeUInt16BE(0x8769,10);t.writeUInt16BE(4,12);t.writeUInt32BE(1,14);t.writeUInt32BE(26,18);
  t.writeUInt16BE(1,26);t.writeUInt16BE(0x9003,28);t.writeUInt16BE(2,30);t.writeUInt32BE(20,32);t.writeUInt32BE(44,36);t.write(stamp,44);
  const b=Buffer.concat([Buffer.from('Exif\0\0'),t]),h=Buffer.from([0xFF,0xE1,0,0]);h.writeUInt16BE(b.length+2,2);
  return Buffer.concat([base.subarray(0,2),h,b,base.subarray(2)]);
}
(async()=>{
  const b=await chromium.launch(),errs=[];
  const mk=async(init,arg,opt={})=>{const c=await b.newContext({...devices['iPhone 13'],defaultBrowserType:undefined,timezoneId:'Asia/Taipei',...opt});const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));if(init)await p.addInitScript(init,arg);await p.goto(url);return p};
  const mock=({n,reply,edit=true})=>{
    const docs=new Map(),subs=new Set();window.__docs=docs;window.__calls=[];
    for(let i=0;i<n;i++){const d=new Date();d.setHours(i%2?20:7,30,0,0);d.setDate(d.getDate()-1-(i>>1));docs.set('s'+i,{t:+d,sys:136+Math.round(9*Math.sin(i/3))+(i%2?0:4),dia:77+Math.round(5*Math.cos(i/4)),pulse:72+i%7,note:i===2?'<b>頭暈</b>':''})}
    const snap=()=>{const a=[...docs].sort((x,y)=>y[1].t-x[1].t).map(([id,d])=>({id,exists:true,data:()=>d}));return{docs:a,size:a.length,empty:!a.length,metadata:{fromCache:false}}};
    const fire=()=>subs.forEach(f=>f(snap()));
    const q={orderBy:()=>q,limit:()=>q,where:()=>q,onSnapshot(f){subs.add(f);setTimeout(()=>f(snap()));},doc:id=>({set:async d=>{docs.set(id,d);fire()},delete:async()=>{docs.delete(id);fire()}})};
    const sample=()=>{};sample.limits=async()=>({images:{maxCount:1}});sample.json=async(p,o)=>{window.__calls.push(o.images[0].size);if(reply.code)throw reply;return reply};
    window.claude={use:async k=>({sample,db:{collection:()=>q,doc:()=>({onSnapshot(){},set:async()=>{}})},user:{canEdit:async()=>edit}})[k]||null};
  };
  let p=await mk(mock,{n:44,reply:{sys:143,dia:73,pulse:76,sure:true}});
  await p.waitForSelector('.row');await p.waitForTimeout(300);
  assert.equal(await p.locator('#log b b').count(),0,'備註必須跳脫');
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'不可橫向捲動');
  if(out){await p.screenshot({path:out+'/home.png'});await p.screenshot({path:out+'/full.png',fullPage:true})}
  // 用瀏覽器產生 JPEG，再加 EXIF
  const raw=process.env.PHOTO?require('fs').readFileSync(process.env.PHOTO):Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=60;c.height=80;return c.toDataURL('image/jpeg').split(',')[1]}),'base64');
  const f=n=>({name:n+'.jpg',mimeType:'image/jpeg',buffer:jpegWithExif(raw,'2026:01:05 07:12:00\0')});
  await p.setInputFiles('#photo',[f('a'),f('b')]);
  await p.waitForFunction(()=>document.getElementById('sys').value==='143');
  assert.equal(await p.inputValue('#when'),'2026-01-05T07:12');
  assert.match(await p.textContent('#dt'),/第 1 張，共 2 張/);
  if(out)await p.screenshot({path:out+'/confirm.png'});
  await p.click('#save');
  await p.waitForFunction(()=>/第 2 張/.test(document.getElementById('dt').textContent)&&document.getElementById('sys').value==='143');
  await p.click('#save');assert.match(await p.textContent('#msg'),/已經有一樣/);
  await p.click('#cancel');assert.equal(await p.evaluate(()=>window.__docs.size),45);
  // 修改、驗證、刪除、復原
  await p.locator('.row').first().click();await p.fill('#sys','60');await p.click('#save');assert.match(await p.textContent('#msg'),/最低血壓應該/);
  await p.fill('#sys','185');await p.click('#save');await p.waitForSelector('#dlg',{state:'hidden'});assert.match(await p.textContent('#state'),/119/);
  await p.locator('.row').first().click();await p.click('#del');assert.equal(await p.evaluate(()=>window.__docs.size),44);
  await p.click('#toast button');assert.equal(await p.evaluate(()=>window.__docs.size),45);
  for(const v of [7,90,0,30]){await p.click(`#range [data-v="${v}"]`);assert(!/NaN|undefined|Infinity/.test(await p.innerHTML('#chartB')+await p.innerHTML('#stats')))}
  // 辨識失敗 / 不確定 / 無權限 / 空白 / 本機模式
  p=await mk(mock,{n:0,reply:{code:'rate_limited'}});await p.waitForSelector('text=還沒有紀錄');assert(!/NaN/.test(await p.innerHTML('#chartB')));
  if(out)await p.screenshot({path:out+'/empty.png'});
  await p.setInputFiles('#photo',f('a'));await p.waitForSelector('text=用量暫時滿了');
  p=await mk(mock,{n:0,reply:{sys:143,dia:null,pulse:76,sure:false}});await p.setInputFiles('#photo',f('a'));await p.waitForSelector('text=看不太清楚');assert.equal(await p.inputValue('#dia'),'');
  p=await mk(mock,{n:0,reply:{},edit:false});await p.waitForSelector('text=編輯者');await p.waitForTimeout(100);assert(await p.isVisible('#warn'));
  p=await mk(null,null,{colorScheme:'dark'});await p.click('#manual');await p.fill('#sys','118');await p.fill('#dia','72');await p.click('#save');await p.waitForSelector('.row');await p.reload();await p.waitForSelector('.row');assert.match(await p.textContent('.row'),/118\/72/);
  if(out)await p.screenshot({path:out+'/dark.png'});
  // 一般網站模式：手機本機辨識（不需要帳號）
  if(process.env.PHOTO){await p.setInputFiles('#photo',{name:'p.jpg',mimeType:'image/jpeg',buffer:raw});await p.waitForFunction(()=>document.getElementById('sys').value==='143',null,{timeout:15000});
    assert.equal(await p.inputValue('#dia'),'73');assert.equal(await p.inputValue('#pulse'),'76');await p.click('#save');await p.waitForSelector('#dlg',{state:'hidden'})}
  await p.setInputFiles('#photo',f('blank').buffer.length?{name:'x.jpg',mimeType:'image/jpeg',buffer:Buffer.from(await p.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=400;return c.toDataURL('image/jpeg').split(',')[1]}),'base64')}:[]);
  await p.waitForSelector('text=讀不到數字');assert.equal(await p.inputValue('#sys'),'');await p.click('#cancel');
  // 備份還原：同一份匯入兩次不會重複
  const csv={name:'b.csv',mimeType:'text/csv',buffer:Buffer.from('\ufeff日期時間,收縮壓,舒張壓,脈搏,備註\r\n2026-01-02 07:30,131,79,70,"頭,暈"\r\n2026-01-02 20:30,128,75,,""\r\n壞掉')};
  await p.setInputFiles('#imp',csv);await p.waitForSelector('text=還原 2 筆');await p.setInputFiles('#imp',csv);await p.waitForSelector('text=還原 0 筆，2 筆原本就有');
  assert(await p.isVisible('text=頭,暈'));assert(await p.isVisible('#setup'));
  if(out){await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:out+'/local.png'})}
  // 使用者名字：儲存、重開仍在、摘要有名字、紀錄不受影響
  const rows=await p.locator('.row').count();
  await p.click('#nameBtn');await p.click('#nameForm .main');assert(await p.isVisible('#nameMsg'));
  await p.fill('#who-name','<i>王美麗');await p.click('#nameForm .main');await p.reload();await p.waitForSelector('.row');
  assert.equal(await p.textContent('#title'),'<i>王美麗的血壓日記');assert.equal(await p.locator('.row').count(),rows);
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.__t=t}}}));await p.click('#copy');
  assert.match(await p.evaluate(()=>window.__t),/^姓名：<i>王美麗\n/);
  p=await mk(()=>localStorage.getItem('bp-diary')||localStorage.setItem('bp-diary',JSON.stringify({r:{a:{t:Date.now()-1e6,sys:120,dia:70,pulse:60}}})),null,{userAgent:'Mozilla/5.0 Chrome'});
  await p.waitForSelector('.row');assert(await p.isVisible('#who'),'舊資料升級後要詢問名字');
  if(out)await p.screenshot({path:out+'/who.png'});
  await p.click('#whoBtn');await p.fill('#who-name','媽媽');await p.click('#nameForm .main');await p.waitForSelector('#who',{state:'hidden'});
  if(out){await p.waitForTimeout(100);await p.screenshot({path:out+'/named.png'})}
  // 兩個人共用：舊紀錄留給第一個人、存檔一定要選人、互不混雜
  const D=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('bp-diary')));
  await p.click('#tabs .add');await p.fill('#who-name','媽媽');await p.click('#nameForm .main');assert.match(await p.textContent('#nameMsg'),/一樣的名字/);
  await p.fill('#who-name','爸爸');await p.click('#nameForm .main');await p.waitForSelector('#nameDlg',{state:'hidden'});
  assert.equal(await p.textContent('#title'),'爸爸的血壓日記');assert.equal(await p.locator('.row').count(),0);
  await p.click('#manual');await p.fill('#sys','151');await p.fill('#dia','85');await p.click('#save');
  assert.match(await p.textContent('#msg'),/請先選/);assert.equal(Object.keys((await D()).r).length,1);
  if(out)await p.screenshot({path:out+'/pick.png'});
  await p.click('#pickB >> text=爸爸');assert.match(await p.textContent('#save'),/存給爸爸/);await p.click('#save');await p.waitForSelector('#dlg',{state:'hidden'});
  assert.equal(await p.locator('.row').count(),1);assert.match(await p.textContent('.row'),/151\/85/);
  if(out)await p.screenshot({path:out+'/two.png'});
  await p.click('#setBtn');await p.fill('#sysHi','140');await p.click('#setForm .main');await p.waitForSelector('#setDlg',{state:'hidden'});
  assert.match(await p.textContent('#ref'),/90–139/);
  await p.click('#tabs >> text=媽媽');assert.match(await p.textContent('.row'),/120\/70/);assert.equal(await p.locator('.row').count(),1);assert.match(await p.textContent('#ref'),/90–129/);
  await p.click('#nameBtn');await p.click('#nameDel');assert.match(await p.textContent('#nameMsg'),/不能移除/);await p.click('#nameCancel');
  // 記錯人可以改
  await p.locator('.row').first().click();await p.click('#pickB >> text=爸爸');await p.click('#save');await p.waitForSelector('#dlg',{state:'hidden'});assert.equal(await p.locator('.row').count(),2);
  await p.reload();await p.waitForSelector('.row');assert.equal(await p.textContent('#title'),'爸爸的血壓日記');
  await p.click('#tabs >> text=媽媽');await p.click('#manual');await p.fill('#sys','122');await p.fill('#dia','71');await p.click('#pickB >> text=媽媽');await p.click('#save');await p.waitForSelector('#dlg',{state:'hidden'});
  // 備份 → 新手機還原，兩個人分開
  const [dlw]=await Promise.all([p.waitForEvent('download'),p.click('#csv')]);const csv2=require('fs').readFileSync(await dlw.path());
  p=await mk(null,null,{userAgent:'Mozilla/5.0 Chrome'});await p.setInputFiles('#imp',{name:'b.csv',mimeType:'text/csv',buffer:csv2});await p.waitForSelector('text=還原 3 筆');
  await p.click('#tabs >> text=媽媽');assert.equal(await p.locator('.row').count(),1);await p.click('#tabs >> text=爸爸');assert.equal(await p.locator('.row').count(),2);
  p=await mk(null,null,{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari Line/14.0.0'});
  assert.match(await p.getAttribute('#setup a','href'),/openExternalBrowser=1/);
  assert.deepEqual(errs,[]);await b.close();console.log('OK');
})().catch(e=>{console.error(e);process.exit(1)});
