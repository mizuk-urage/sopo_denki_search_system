const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),assert=require('assert/strict');
process.chdir(require('node:path').resolve(__dirname,'..'));
const server=require('http').createServer((req,res)=>{
let f=decodeURIComponent(req.url.split('?')[0]).slice(1)||'index.html';
if(!/^(?:(?:vendor\/pdfjs(?:\/(?:cmaps|standard_fonts))?|icons|data)\/)?[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(f)){res.writeHead(404).end();return}
if(!path.resolve(f).startsWith(process.cwd()+path.sep)||path.resolve(f).startsWith(path.resolve('token')+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404).end();return}
res.setHeader('Content-Type',({js:'application/javascript',html:'text/html',css:'text/css',json:'application/json',webmanifest:'application/manifest+json',png:'image/png'})[f.split('.').pop()]||'application/octet-stream');fs.createReadStream(f).pipe(res)});
server.listen(0,'127.0.0.1',async()=>{
let browser;
try{
browser=await chromium.launch({channel:'chrome',headless:true});const c=await browser.newContext({viewport:{width:390,height:840}}),p=await c.newPage();p.setDefaultTimeout(16000);
const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
const url='http://127.0.0.1:'+server.address().port+'/';



await c.route("https://raw.githubusercontent.com/**",r=>r.fulfill({status:404,headers:{"access-control-allow-origin":"*"}}));
await p.goto(url+"search.html");
await p.waitForFunction(()=>navigator.serviceWorker.controller);
await p.waitForTimeout(500);
await c.setOffline(true);
await p.click("#documents-tab");
for(const [area,kind] of [["indoor","屋内"],["outdoor","屋外"]]){
  await p.setInputFiles("#slot-file-power-"+area+"-first","../sopo_search_system_test_samples/data/pdfs/電力シート_"+kind+"_1エリ.pdf");
  await p.click(".create-project-pages:enabled");
  await p.waitForFunction(()=>document.querySelector("#upload-status").textContent.includes("件の企画ページ"));
}
await p.click("#projects-tab");
await p.waitForSelector(".flag");
console.log("registered",await p.locator(".card .title-link").count());
await p.click('[data-filter=indoor]');
await p.click("#more-filter");
const select=p.getByLabel("屋内使用系統",{exact:true});
await select.selectOption({label:"なし"});
assert.equal(await p.locator(".title-link").count(),4);
await p.click("#filter-chips button:first-child");
await select.selectOption({label:"1E棟4階 緑1"});
async function checkFlags(){
  assert(await p.locator(".card").first().evaluate(card=>{
    const flags=card.querySelector(".flag-set"),r=flags.getBoundingClientRect(),box=card.getBoundingClientRect();
    return !flags.textContent.trim()&&r.top-box.top<32&&box.right-r.right<32&&Math.abs(r.top-card.querySelector("h2").getBoundingClientRect().top)<6&&r.height<=34&&card.querySelector("h2").getBoundingClientRect().right<=r.left;
  }));
}
await checkFlags();
assert.equal(await p.locator(".title-link").count(),1);
const name=await p.innerText(".title-link");
await p.fill("#query",name.slice(0,2));
const flagStroke=()=>p.locator(".flag.f0 svg").first().evaluate(svg=>getComputedStyle(svg).stroke);
const gray="rgb(119, 130, 142)";
assert.equal(await flagStroke(),gray);
await p.click(".flag.f0");
assert.notEqual(await flagStroke(),gray);
await p.click(".flag.f1");
await p.click('[data-group=flags][data-val="フラグ1"]');
assert.equal(await p.locator(".title-link").count(),1);
assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
await p.click(".title-link");await p.waitForSelector(".detail-card");
assert.equal(await p.locator(".power-source").count(),0);
assert.deepEqual(await p.locator(".info-heading").allTextContents(),["基本情報","補足情報"]);
assert.deepEqual(await p.locator(".detail-card dt").allTextContents(),["企画番号","団体名","実施場所","控室","使用電力"]);
assert.equal(await p.locator(".supplementary-card .flag").count(),0);
assert(await p.locator(".supplementary-card").innerText().then(t=>t.includes("資料エリア")));
assert.equal(await p.locator(".flag[aria-pressed=true]").count(),2);
await checkFlags();
assert.deepEqual(await p.locator('.detail-field:has-text("判定した系統") dd div').allTextContents(),["1E棟5階 緑1","1E棟5階 緑2","1E棟4階 緑1","控室：1E棟5階 緑3"]);
await p.click(".detail-card .flag.f1");
assert.equal(await p.locator(".detail-card .flag.f1 svg").evaluate(svg=>getComputedStyle(svg).stroke),gray);
await p.click(".back-link");
await p.waitForSelector(".title-link");
assert.equal(await p.inputValue("#query"),name.slice(0,2));
assert.equal(await p.locator(".flag[aria-pressed=true]").count(),1);
await p.click("#documents-tab");
await p.click("#refresh-data");
await p.waitForFunction(()=>document.querySelector("#sync-notice").textContent.includes("40件を再読み取り"));
await p.click("#projects-tab");
assert.equal(await p.locator(".flag[aria-pressed=true]").count(),1);
await p.setViewportSize({width:1320,height:920});
await p.goto(url+"index.html");
assert(await p.locator("#guide-notice").isHidden());
await p.goto(url+"admin.html");
await p.click('[data-tab=help]');
await p.getByLabel("自由記入欄").fill("連絡事項\n確認用");await p.click('[data-tab=power]');
await p.fill("#filter-settings input >> nth=0","対応中");
await p.click('[data-tab=projects]');
await p.waitForSelector(".assign-grid tbody tr");
assert.equal(await p.locator(".choice-palette button").count(),66);
assert.equal(await p.locator(".item-group[open]").count(),1);
for(const selector of [".item-group",".choice-palette"]){
  const groups=p.locator(selector+" .option-area");
  assert.equal(await groups.count(),7);
  assert(await groups.evaluateAll(gs=>gs.every(g=>g.open)));
  const event=groups.nth(1);
  const toggle=event.locator("summary");
  assert.equal(await toggle.innerText(),"催事");
  await toggle.click();
  assert(await event.locator(".area-options").isHidden());
  assert(await groups.first().locator(".area-options").isVisible());
  await toggle.click();
}
await p.click(".item-group > summary");
assert(await p.locator(".new-option").isHidden());
await p.click(".item-group > summary");
assert.equal(await p.locator(".item-group").getByLabel("項目名",{exact:true}).inputValue(),"屋外使用系統");
const firstOption=p.getByLabel("選択肢 1",{exact:true});
await firstOption.fill("変更後");
await firstOption.press("Tab");
await p.locator(".choice-palette").getByRole("button",{name:"変更後",exact:true}).click();
await p.locator(".assign-grid tbody td button").first().click();
assert.equal(await p.locator(".assign-grid tbody tr").first().locator("td").last().innerText(),"変更後");
p.once("dialog",d=>d.accept());
await p.getByRole("button",{name:"項目を削除",exact:true}).click();
await p.waitForSelector(".sheet-table tbody tr");
assert.equal(await p.locator(".item-group").count(),0);
await p.getByLabel("追加する項目名").fill("貸出備品");
await p.getByRole("button",{name:"＋ 項目を追加",exact:true}).click();
await p.waitForSelector(".assign-grid tbody tr");
assert.equal(await p.locator(".assign-grid tbody tr").count(),18);
async function checkOriginal(selector,escape=false){
  const opener=p.locator(selector).first();
  await opener.click();
  await p.waitForSelector("#original[open] #proof canvas",{state:"attached"});
  assert(await p.isVisible("#back-report"),"原本の戻るボタンが見えない");
  assert(await p.isVisible("#proof canvas"));
  if(escape)await p.keyboard.press("Escape");else await p.click("#back-report");
  assert.equal(await p.locator("dialog[open]").count(),0);
  assert(await opener.evaluate(b=>document.activeElement===b));
}
await checkOriginal(".assign-grid tbody small button");
for(const label of ["机","椅子"]){
  await p.getByLabel("新しい選択肢",{exact:true}).fill(label);
  await p.getByRole("button",{name:"＋ 選択肢",exact:true}).click();
  await p.locator(".assign-grid tbody tr").first().getByRole("button",{name:new RegExp(label+"$")}).click();
}
const grid=p.locator(".assign-grid");
assert.equal(await grid.locator("thead th").count(),3);
const first=grid.locator("tbody tr").first();
const assigned=first.locator("td").last();
assert.equal(await assigned.innerText(),"机、椅子");
const palette=p.locator(".choice-palette");
assert(await grid.evaluate(g=>g.scrollHeight<=g.clientHeight));
const y=await grid.evaluate(g=>g.scrollTop);
await palette.getByRole("button",{name:"机",exact:true}).click();
assert.equal(await grid.evaluate(g=>g.scrollTop),y);
assert.equal(await first.locator("td button").innerText(),"○");
await first.locator("td button").click();
assert.equal(await assigned.innerText(),"椅子");
await p.locator("#projects").getByRole("button",{name:"元に戻す",exact:true}).click();
assert.equal(await assigned.innerText(),"机、椅子");
for(let i=0;i<14;i++){
  await p.getByLabel("新しい選択肢",{exact:true}).fill("長い選択肢名のテスト "+i);
  await p.getByRole("button",{name:"＋ 選択肢",exact:true}).click();
}
assert.equal(await grid.locator("thead th").count(),3);
for(const loc of [palette,grid])assert(await loc.evaluate(e=>e.scrollWidth<=e.clientWidth));
await p.getByLabel("追加する項目名").fill("担当班");
await p.getByRole("button",{name:"＋ 項目を追加",exact:true}).click();
const team=p.locator(".item-group").last();
await team.getByLabel("新しい選択肢").fill("案内班");
await team.getByRole("button",{name:"＋ 選択肢",exact:true}).click();
await first.locator("td button").click();
assert.equal(await assigned.innerText(),"案内班");
await p.locator(".edit-tabs").getByText("貸出備品",{exact:true}).click();
assert.equal(await assigned.innerText(),"机、椅子");
await p.locator(".edit-tabs").getByText("担当班",{exact:true}).click();
assert.equal(await assigned.innerText(),"案内班");
await p.getByRole("button",{name:"企画情報の修正・一括編集"}).click();
await checkOriginal(".sheet-table tbody button",true);
await p.getByLabel("編集する項目").selectOption("projectName");
await p.getByLabel("修正値").fill("確認用カフェ");
await p.locator(".sheet-table tbody input").first().click();
await p.getByRole("button",{name:"選択行に設定"}).click();
assert(await p.isVisible(".attribute-editor"));
assert.deepEqual(await p.getByLabel("入力形式").locator("option").allTextContents(),["複数選択","自由記述"]);
assert(await p.locator(".sheet-table").evaluate(t=>t.clientHeight>=t.scrollHeight));
await p.locator(".table-scroll").evaluate(t=>t.scrollLeft=160);
await p.waitForFunction(()=>document.querySelector(".sheet-table").scrollLeft>0);
await p.getByLabel("追加する項目名").fill("搬入場所");
await p.getByLabel("入力形式").selectOption("text");
assert((await p.innerText(".attribute-editor")).includes("文字や文章"));
await p.getByRole("button",{name:"＋ 項目を追加",exact:true}).click();
await p.getByLabel("内容",{exact:true}).fill("東門");
await p.locator(".sheet-table tbody input").first().click();
await p.getByRole("button",{name:"選択行に設定"}).click();
await p.locator(".edit-tabs").getByText("貸出備品",{exact:true}).click();
assert.equal(await p.locator(".assign-grid tbody tr").first().locator("td").last().innerText(),"机、椅子");
await p.locator(".edit-tabs").getByText("搬入場所",{exact:true}).click();
assert.equal(await p.locator(".sheet-table tbody .target").first().innerText(),"東門");
await p.click("#apply");
console.log(await p.innerText("#status"));
await p.goto(url+"index.html");
await p.waitForSelector("#guide-notice");
assert.equal(await p.innerText("#guide-notice"),"連絡事項\n確認用");
await p.goto(url+"search.html");await p.waitForSelector(".title-link");
await p.click("#filter-chips button:last-child");await p.click("#clear");
await p.click("#more-filter");
assert.equal(await p.locator('[data-val="対応中"]').count(),1);
for(const label of ["机","椅子"]){
  await p.getByRole("button",{name:label,exact:true}).click();
  assert.equal(await p.innerText(".title-link"),"確認用カフェ");
  await p.click("#filter-chips button:first-child");
}
assert.equal(await p.locator('[data-val="東門"]').count(),0);
assert.equal(await p.locator('[data-val="案内班"]').count(),1);
await p.evaluate(()=>{
  const s=JSON.parse(localStorage.getItem(Sopo.key));
  const row=Object.values(s.settings.projects.changes).find(r=>r.projectName==="確認用カフェ");
  row.approvedPower="98765W";row._source.fields.approvedPower="99999W";
  localStorage.setItem(Sopo.key,JSON.stringify(s));
});
await p.reload();
await p.fill("#query","東門");
await p.waitForSelector(".card .conflict");
assert((await p.innerText(".card .conflict")).includes("使用電力が競合しています"));
assert.equal(await p.innerText(".card .power-reading"),"使用電力：98765W");
assert.deepEqual(await p.locator(".card .meta span").evaluateAll(ss=>ss.map(x=>x.textContent.split("：")[0])),["企画番号","団体名","実施場所","控室","使用電力"]);
assert.equal(await p.innerText(".title-link"),"確認用カフェ");
await p.click(".title-link");
await p.waitForSelector(".supplementary-card");
assert((await p.innerText(".detail-card .conflict")).includes("電力シート："));
assert.equal(await p.innerText(".detail-card .power-reading"),"98765W");
assert.equal(await p.innerText('.supplementary-card .detail-field:has-text("搬入場所") dd'),"東門");
assert.equal(await p.innerText('.supplementary-card .detail-field:has-text("貸出備品") dd'),"机、椅子");
await p.goto(url+"admin.html");
await p.click('[data-tab=projects]');
await p.getByRole("button",{name:"設定の値を維持"}).first().click({timeout:5000});
await p.click("#apply");
await p.goto(url+"search.html");
await p.fill("#query","東門");
await p.waitForSelector(".card .power-reading");
assert.equal(await p.innerText(".card .power-reading"),"使用電力：98765W");
assert.equal(await p.locator(".card .conflict").count(),0);
await p.evaluate(()=>{
  const stored=JSON.parse(localStorage.getItem(Sopo.key));
  const cfg=stored.settings.projects;
  cfg.attributes=[{id:"outdoorCircuit",name:"屋外使用系統",type:"multi",area:"outdoor",filter:true,show:true,options:[{id:"a",name:"A"}]}];
  cfg.changes={[JSON.stringify(["2026","outdoor","001"])]:{outdoorCircuit:["a"],organization:"確認用"}};
  localStorage.setItem(Sopo.key,JSON.stringify(stored));
});
await p.goto(url+"admin.html");
await p.click('[data-tab=projects]');
await p.waitForSelector(".item-group");
p.once("dialog",d=>d.accept());
await p.getByRole("button",{name:"項目を削除",exact:true}).click();
await p.waitForSelector(".sheet-table tbody tr");
await p.click("#apply");
await p.reload();
await p.click('[data-tab=projects]');
await p.waitForSelector(".sheet-table tbody tr");
assert.equal(await p.locator(".item-group").count(),0);
assert.deepEqual(await p.evaluate(()=>Object.values(Sopo.active.projects.changes)),[{organization:"確認用"}]);
await p.goto(url+"search.html");
await p.click("#clear");
await p.waitForSelector(".title-link");
await p.click("#more-filter");
assert(!(await p.innerText("#more-panel")).includes("屋外使用系統"));
assert.equal(errors.length,0);
console.log("PASS offline flags, combined filters, return, outdoor multiple assignments, edits");
}catch(e){console.error(e.message.slice(0,480));process.exitCode=1}finally{await browser?.close();server.close()}
});
