const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
process.chdir(require('node:path').resolve(__dirname,'..'));
const server=require('http').createServer((req,res)=>{
let f=decodeURIComponent(req.url.split('?')[0]).slice(1)||'index.html';
if(!/^[a-zA-Z0-9._-]+$/.test(f)&&!/^vendor\/pdfjs\/[a-z.]+$/.test(f)){res.writeHead(404).end();return}
if(!path.resolve(f).startsWith(process.cwd()+path.sep)||!fs.existsSync(f)){res.writeHead(404).end();return}
res.setHeader('Content-Type',({js:'application/javascript',html:'text/html',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',png:'image/png'})[f.split('.').pop()]||'application/octet-stream');fs.createReadStream(f).pipe(res)});
server.listen(0,'127.0.0.1',async()=>{
let browser;
try{
browser=await chromium.launch({channel:'chrome',headless:true});const c=await browser.newContext({serviceWorkers:"block"}),p=await c.newPage();p.setDefaultTimeout(8000);
p.on('pageerror',e=>console.error('PAGEERROR',e.message));
const url='http://127.0.0.1:'+server.address().port+'/';


const {seal}=await import('../token-store.js');
const password="offline-browser-test-password",mockToken="github_pat_mock";
const encrypted=await seal(mockToken,password);
let published=null,writes=0,reads=0,deny=false;
await c.route('**/publish-key.json',route=>route.fulfill({body:encrypted,contentType:'application/json'}));
const headers={"access-control-allow-origin":"*","access-control-allow-methods":"GET, PUT, OPTIONS","access-control-allow-headers":"authorization,content-type,cache-control,pragma"};
async function raw(route){
  assert(route.request().url().endsWith('/sopo_denki_search_system_key/main/settings.json'));
  return route.fulfill({headers,status:published?200:404,body:published||''});
}
await c.route("https://raw.githubusercontent.com/**",raw);
await c.route("https://api.github.com/**",async route=>{
 const req=route.request();
 if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
 assert(req.url().includes('/sopo_denki_search_system_key/contents/settings.json'));
 assert(req.headers().authorization==="Bearer "+mockToken);
 if(req.method()==="GET"){
   reads++;
   if(!published)return route.fulfill({status:404,headers});
   return route.fulfill({headers,json:{type:"file",encoding:"base64",sha:"previous",content:Buffer.from(published).toString('base64')}});
 }
 if(deny)return route.fulfill({status:403,headers,json:{message:"Forbidden"}});
 const data=req.postDataJSON();
 assert.equal(data.branch,"main");assert.equal(data.sha,published?'previous':undefined);
 published=Buffer.from(data.content,"base64").toString();
 assert(!published.includes(mockToken)&&!published.includes(password));
 assert.equal(JSON.parse(published).schema,1);
 writes++;await route.fulfill({headers,json:{ok:true}});
});
// PC without a mouse, with the remote settings request held open.
await p.addInitScript(()=>{
  const original=window.matchMedia.bind(window);
  window.matchMedia=query=>query.includes("any-hover")?original("not all"):original(query);
});
let release;
const blocked=new Promise(resolve=>release=resolve);
await p.route("https://raw.githubusercontent.com/**",async route=>{await blocked;await raw(route)});
await p.goto(url+'index.html');
assert(await p.isVisible("#guide-admin"));
release();
await p.evaluate(()=>Sopo.ready);
await p.unrouteAll();
await p.click("#guide-admin");
await p.click('[data-tab=help]');
const mobile=await browser.newContext({serviceWorkers:"block",isMobile:true,hasTouch:true,userAgent:"Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36"});
await mobile.route("https://raw.githubusercontent.com/**",raw);
const phone=await mobile.newPage();
await phone.goto(url+'index.html');await phone.evaluate(()=>Sopo.ready);
assert(await phone.isHidden("#guide-admin"));
await phone.goto(url+'admin.html');assert(await phone.isHidden("#editor"));
await mobile.close();
console.log("PASS admin entry: mouse-free desktop, slow settings, mobile hidden");await p.fill('#form input >> nth=0','公開テスト');
assert.equal(await p.innerText("#publish"),"アップロード");
async function begin(){await p.click('#apply');await p.click('[data-tab=share]');await p.click('#publish')}
async function publish(pw=password){await p.fill('#publish-password',pw);await p.click('#confirm-publish')}
await begin();
assert((await p.innerText('#version')).includes("ver.--/--/--/--:--"));
await publish("wrong");await p.waitForSelector('#confirm-publish:enabled');assert.equal(reads,0);
const uploadStart=await p.evaluate(()=>Date.now());
await publish();await p.waitForSelector('#publish-dialog',{state:'hidden'});assert.equal(writes,1);
const first=JSON.parse(published).savedAt;
assert(Date.parse(first)>=uploadStart);
await begin();
assert((await p.innerText('#version')).includes(await p.evaluate(()=>formatSettingsVersion(Sopo.published.savedAt))));
deny=true;await publish();await p.waitForSelector('#confirm-publish:enabled');
assert.equal(await p.evaluate(()=>Sopo.published.savedAt),first);
assert.equal(writes,1);deny=false;await p.click('#cancel-publish');
await begin();await publish();await p.waitForSelector('#publish-dialog',{state:'hidden'});assert.equal(writes,2);
const second=await browser.newContext({serviceWorkers:'block'}),q=await second.newPage();
await second.route("https://raw.githubusercontent.com/**",raw);
await q.goto(url+'index.html');await q.waitForFunction(()=>document.querySelector('h1').textContent==='公開テスト',null,{timeout:4000});
const publicVersion=await q.innerText("#settings-version");
await q.evaluate(()=>localStorage.setItem(Sopo.key,JSON.stringify({base:Sopo.published.savedAt,settings:{...Sopo.published,savedAt:"2030-01-01T00:00:00Z"}})));
await q.reload();await q.evaluate(()=>Sopo.ready);
assert.equal(await q.innerText("#settings-version"),publicVersion);
await second.unrouteAll();
await second.route("https://raw.githubusercontent.com/**",r=>r.abort());
await q.addInitScript(()=>Object.defineProperty(navigator,"onLine",{get:()=>localStorage.getItem("simulateOffline")!=="1"}));
await q.evaluate(()=>localStorage.setItem("simulateOffline","1"));
await q.reload();await q.waitForFunction(()=>document.querySelector('h1').textContent==='公開テスト',null,{timeout:4000});
await q.evaluate(()=>localStorage.removeItem("simulateOffline"));
const good=published;
for(const bad of [null,"bad json",'{"schema":1}',JSON.stringify({...JSON.parse(good),savedAt:null})]){
  await second.unrouteAll();
  await second.route("https://raw.githubusercontent.com/**",raw);
  published=good;await q.reload();await q.evaluate(()=>Sopo.ready);
  assert.equal(await q.innerText("h1"),"公開テスト");
  published=bad;await q.reload();await q.evaluate(()=>Sopo.ready);
  assert(await q.evaluate(()=>Sopo.published===Sopo.remote&&!!Sopo.remote&&!!Sopo.warning));
  assert.equal(await q.innerText("h1"),"公開テスト");
}
published=JSON.stringify({...JSON.parse(good),indoorWatts:999});
await begin();await publish();await p.waitForSelector('#confirm-publish:enabled');assert.equal(writes,2);assert((await p.innerText('#publish-message')).includes('変更されています'));
console.log('PASS mock GitHub: wrong password, create, update, fresh browser, offline fallback, conflict');
}catch(e){console.error(e.message.slice(0,480));process.exitCode=1}finally{await browser?.close();server.close()}
});
