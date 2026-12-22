/* App logic is intentionally independent of replaceable data.json. */
if(typeof module!=="undefined"&&!globalThis.ProjectTools)require("./project-tools.js");
function normalize(value) {
  return ProjectTools.numberKey(value);
}

function formatApprovedPower(value) {
  const text=String(value ?? "").trim().normalize("NFKC").replace(/(?<=\d)\s+(?=\d)/g, "");
  if (!text) return "";
  return text.replace(/(?<=[Ww])\(/g," (").replace(/(\d[\d,]*(?:\.\d+)?)(\s*[Ww])?/g, (_, number) => `${number}W`);
}

function isHighApprovedPower(value) {
  return isLargePowerProject({approvedPower:value,area:"indoor"});
}

function powerCategory(record) {
  const values=formatApprovedPower(record?.approvedPower).match(/\d[\d,]*(?:\.\d+)?/g);
  if (!values) return "未検出";
  const largest=Math.max(...values.map(n=>Number(n.replaceAll(",",""))));
  const area=record.area==="outdoor"?"outdoor":"indoor";
  const settings=globalThis.sopoAdminSettings;
  const limit=settings?.[area+"Watts"]??(area==="outdoor"?400:1600);
  const inclusive=settings?.[area+"Inclusive"]??(area==="outdoor");
  if(inclusive?largest>=limit:largest>limit)return "大電力";
  return largest>0?"通常電力":"0W";
}

function isLargePowerProject(record) {
  return powerCategory(record)==="大電力";
}

function recordFields(record) {
  const indoor=record.area==="indoor";
  const labels=record.fieldLabels||{projectNumber:"企画番号",projectName:"企画名",organization:"団体名",
    place:indoor?"実施場所":"テント番号",controlRoom:"控室",approvedPower:"許可電力",powerDetails:indoor?"使用系統":"電ドラ情報"};
  return Object.entries(labels).map(([id,label])=>{
    const value=id==="place"?record.location||record.tentNumber:id.startsWith("extra_")?record.extraFields?.[id]:record[id];
    return [label,value||"",id];
  });
}

const basicFields=[["projectNumber","企画番号"],["organization","団体名"],["place","実施場所"],["controlRoom","控室"],["approvedPower","使用電力"]];
function basicRows(record){
  const room=record.controlRoom||String(record.otherText||"").match(/控室\s*([^。\n]+)/)?.[1]||"";
  return basicFields.map(([id,label])=>{
    let value=record[id];
    if(id==="place")value=globalThis.Sopo.placeText(record);
    if(id==="controlRoom")value=/^(なし|無|-)$/u.test(room.trim())?"":room;
    return [label,value===0?"0":value||"なし",id];
  });
}

function detailFields(record) {
  const settings=globalThis.sopoAdminSettings;
  const specs=new Map();
  for(const area of ["indoor","outdoor"]){
    const fields=settings?.[area]?.enabled?settings[area].fields:globalThis.Sopo?.defaults[area].fields;
    for(const f of fields||[]) {
      if(f.id==="projectName"||basicFields.some(([id])=>f.id===id))continue;
      const label=f.label;
      if(!specs.has(label))specs.set(label,{});
      specs.get(label)[area]=f.id;
    }
  }
  const values=new Map(recordFields(record).map(([label,value,id])=>[id,value]));
  const rows=basicRows(record);
  rows.push(["資料エリア",record.region||"なし"]);
  for(const [label,ids] of specs){
    const id=ids[record.area];
    rows.push([label,values.get(id)||"なし",id]);
  }
  return rows;
}

function searchable(record) {
  return normalize([
    record.projectNumber, record.projectName, record.tentNumber,
    ...(record.circuits||[]), ...Object.values(record.attributes||{}).flat(), ...Object.values(record.extraFields||{}), record.controlRoom, ...(record.keywords || []), record.location, record.organization, record.approvedPower, record.powerDetails, record.region, record.otherText, record.searchText
  ].join(" "));
}

function matchPdfPages(projectName, pageTexts) {
  const term = ProjectTools.nameKey(projectName);
  if (term.length < 2 || !Array.isArray(pageTexts)) return [];
  return pageTexts.flatMap((text, index) => ProjectTools.nameKey(text).includes(term) ? [index + 1] : []);
}

function wiringPageSelection(projectName, pageTexts, pageCount) {
  const matchedPages=matchPdfPages(projectName,pageTexts);
  const total=Math.max(1,Number(pageCount)||pageTexts?.length||1);
  return {matchedPages,displayPages:matchedPages.length?matchedPages:Array.from({length:total},(_,index)=>index+1),fallback:matchedPages.length===0};
}

const isAreaSpecific=record=>Boolean(record.region)&&record.region!=="全体";
const completeness=record=>["projectName","organization","tentNumber","location","approvedPower","powerDetails","searchText"]
  .filter(field=>record[field]).length;

function mergeReferences(refs) {
  const groups=new Map();
  for(const ref of refs){
    const key=JSON.stringify([ref.docId||"",ref.role||"",ref.label||""]);
    const prior=groups.get(key);
    groups.set(key,prior?{
      ...prior,
      pageStart:Math.min(prior.pageStart,ref.pageStart),
      pageEnd:Math.max(prior.pageEnd,ref.pageEnd)
    }:ref);
  }
  return [...groups.values()];
}

function mergeProject(previous,record) {
  // Area-specific sheets take precedence. Within a tier, prefer the fuller record.
  const preferFirst=isAreaSpecific(previous)!==isAreaSpecific(record)
    ? isAreaSpecific(previous) : completeness(previous)>=completeness(record);
  const [preferred,other]=preferFirst?[previous,record]:[record,previous];
  const merged={...preferred};
  for(const field of ["organization","location","tentNumber","approvedPower","controlRoom","powerDetails","otherText"]){
    if(!merged[field]&&other[field])merged[field]=other[field];
  }
  merged.region=preferred.region||other.region;
  merged.searchText=[...new Set([previous.searchText,record.searchText].filter(Boolean))].join(" ");
  merged.keywords=[...new Set([...(previous.keywords||[]),...(record.keywords||[])])];
  merged.localReferences=mergeReferences([...(previous.localReferences||[]),...(record.localReferences||[])]);
  return merged;
}

function uniqueProjects(records) {
  const unique=new Map();
  const ordered=[...records].sort((a,b)=>Number(isAreaSpecific(b))-Number(isAreaSpecific(a)));
  for(const record of ordered){
    const key=ProjectTools.sourceKey(record);
    const previous=unique.get(key);
    unique.set(key,previous?mergeProject(previous,record):record);
  }
  return [...unique.values()];
}

// Built-in records have no local sources. Drop a local record only if its last source goes away.
function filterReferences(records,keep) {
  return records.flatMap(record=>{
    const refs=record.localReferences||[];
    const localReferences=refs.filter(keep);
    return refs.length&&!localReferences.length?[]:[{...record,localReferences}];
  });
}

if (typeof document !== "undefined") {
const state = { records: [], filter: "all" };
const input = document.querySelector("#query");
const results = document.querySelector("#results");
const status = document.querySelector("#status");
const uploadStatus = document.querySelector("#upload-status");
let installPromptEvent = null;
const installButton = document.querySelector("#install-app");
const installHelp = document.querySelector("#install-help");
const installStatus = document.querySelector("#install-status");
const installCard = document.querySelector("#install-card");
const updateButton = document.querySelector("#update-app");
const updateStatus = document.querySelector("#update-app-status");
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true || new URLSearchParams(location.search).get("source") === "pwa";

if (isStandalone || !installHelp) {
  if (installCard) installCard.hidden = true;
} else if (isIOS) {
  installHelp.textContent = "iPhoneではSafariの共有ボタンから「ホーム画面に追加」を選んでください。";
} else {
  installHelp.textContent = "スマートフォンではホーム画面に追加できます。対応ブラウザーなら下のボタンから進めます。";
}

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault(); installPromptEvent = event;
  if (installButton) installButton.hidden = false;
});
installButton?.addEventListener("click", async () => {
  if (!installPromptEvent) return;
  await installPromptEvent.prompt();
  const choice = await installPromptEvent.userChoice;
  installStatus.textContent = choice.outcome === "accepted" ? "インストールを開始しました。" : "インストールはキャンセルされました。ブラウザーのメニューからも追加できます。";
  installPromptEvent = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  if (installButton) installButton.hidden = true;
  installPromptEvent = null;
  if (installCard) installCard.hidden = true;
});
document.querySelector("#share-app")?.addEventListener("click", async () => {
  try {
    if (navigator.share) await navigator.share({ title: document.title, text: "学園祭 企画検索", url: location.href.split("#")[0] });
    else { await navigator.clipboard.writeText(location.href.split("#")[0]); installStatus.textContent = "アプリのリンクをコピーしました。"; }
  } catch (error) { if (error.name !== "AbortError") installStatus.textContent = "リンクを共有できませんでした。ブラウザーのアドレスをコピーしてください。"; }
});
updateButton?.addEventListener("click", async () => {
  if (!("serviceWorker" in navigator) || !location.protocol.startsWith("http")) {
    updateStatus.textContent="HTTPSで公開した画面で確認できます。";
    return;
  }
  updateButton.disabled=true;
  updateStatus.textContent="最新版を確認しています…";
  let reloaded=false;
  const reload=()=>{if(!reloaded){reloaded=true;location.reload();}};
  navigator.serviceWorker.addEventListener("controllerchange",reload,{once:true});
  try {
    const registration=await navigator.serviceWorker.getRegistration();
    if(!registration) throw new Error("Service Worker is not registered");
    await registration.update();
    if(registration.installing || registration.waiting) updateStatus.textContent="新しい版を取得しました。画面を更新します…";
    else updateStatus.textContent="すでに最新版、または公開処理中です。少し待ってもう一度お試しください。";
  } catch (error) {
    updateStatus.textContent="最新版を確認できませんでした。通信状況を確認してください。";
  } finally { updateButton.disabled=false; }
});

if(uploadStatus && location.protocol==="file:"){
  document.querySelectorAll(".slot-file-input").forEach(input=>input.disabled=true);
  uploadStatus.textContent="資料の登録にはGitHub PagesなどHTTPSのURLで開いてください。この単体HTMLは検索・閲覧用です。";
}
const localDocuments = [];
const generatedStorageKey = "festival-search-generated-projects-v1";
const powerGroups=[
  {id:"indoor",area:"屋内",areaKey:"indoor",items:[["third","第三エリア"],["second","第二エリア"],["first","第一エリア"],["taiiku","体芸エリア"],["other","その他"]]},
  {id:"outdoor",area:"屋外",areaKey:"outdoor",items:[["second-third","第二・第三エリア"],["stone-plaza","石の広場周辺"],["first","第一エリア"],["matsumi","松美池周辺"],["hall","会館エリア"],["taiiku","体芸エリア"],["other","その他"]]}
];
const powerSlots=powerGroups.flatMap(group=>[
  ...group.items.map(([key,region])=>({id:`power-${group.id}-${key}`,type:"電力シート",area:group.area,areaKey:group.areaKey,region})),
  {id:`power-${group.id}-all`,legacyId:`power-${group.id}`,type:"電力シート",area:group.area,areaKey:group.areaKey,region:"全体",single:true}
]);
const uploadSlots=[
  {id:"wiring-indoor",type:"配線図",area:"屋内",areaKey:"indoor"},
  {id:"wiring-outdoor",type:"配線図",area:"屋外",areaKey:"outdoor"},
  ...powerSlots
];
const powerModeStorageKey="festival-search-power-mode-v1";

const dbReady = typeof indexedDB === "undefined" ? Promise.reject(new Error("このブラウザーでは端末保存を使えません")) : new Promise((resolve, reject) => {
  const request = indexedDB.open("festival-search-local", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("documents", { keyPath: "id" });
  request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
});
dbReady.catch(() => {});
function dbAction(mode, action, value) { return dbReady.then(db => new Promise((resolve, reject) => { const tx = db.transaction("documents", mode); const req = action === "getAll" ? tx.objectStore("documents").getAll() : tx.objectStore("documents")[action](value); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); })).catch(error => { throw new Error(error?.message || "端末保存を利用できません。HTTPSのアプリとして開いてください。"); }); }
function slotDocuments(slot){return localDocuments.filter(doc=>doc.type===slot.type&&doc.area===slot.area&&(doc.slotId===slot.id||doc.id===`slot:${slot.id}`||(slot.legacyId&&doc.id===`slot:${slot.legacyId}`)));}
function currentSlotDocument(slot){
  const documents=slotDocuments(slot);
  return documents.find(doc=>doc.id===`slot:${slot.id}`)
    || [...documents].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0))[0]
    || null;
}
function renderUploadSlots(){
  if(!uploadStatus)return;
  for(const slot of uploadSlots){
    const current=currentSlotDocument(slot);
    const statusNode=document.querySelector(`#slot-status-${slot.id}`);
    const label=document.querySelector(`label[for="slot-file-${slot.id}"]`);
    statusNode.textContent=current?`登録中：${current.name}`:"未登録";
    statusNode.title=current?.name||"この枠には資料が登録されていません";
    label.textContent=current?"差し替える":"PDFを選ぶ";
  }
  powerGroups.forEach(group=>updatePowerModeView(group.id));
}
function readPowerMode(groupId){try{return JSON.parse(localStorage.getItem(powerModeStorageKey)||"{}")[groupId]==="single"?"single":"multiple";}catch{return"multiple";}}
function renderPowerSlotGroups(){
  const host=document.querySelector("#power-slot-groups");
  if(!host)return;
  host.innerHTML=powerGroups.map(group=>{
    const mode=readPowerMode(group.id);
    const cards=slots=>slots.map(slot=>`<article class="upload-slot" data-upload-slot="${slot.id}"><h4>${safe(slot.region)}</h4><p class="slot-current" id="slot-status-${slot.id}">読み込み中…</p><input id="slot-file-${slot.id}" class="slot-file-input" type="file" accept=".pdf,application/pdf" data-slot="${slot.id}"><label class="slot-file-label" for="slot-file-${slot.id}">PDFを選ぶ</label></article>`).join("");
    const multi=powerSlots.filter(slot=>slot.areaKey===group.areaKey&&!slot.single);
    const single=powerSlots.filter(slot=>slot.areaKey===group.areaKey&&slot.single);
    return `<section class="power-group" data-power-group="${group.id}"><h3>電力シート · ${group.area}</h3><fieldset class="power-mode"><legend>登録方法</legend><label><input type="radio" name="power-mode-${group.id}" value="multiple" ${mode==="multiple"?"checked":""}>エリア別に複数ファイル</label><label><input type="radio" name="power-mode-${group.id}" value="single" ${mode==="single"?"checked":""}>全体を1ファイル</label></fieldset><p class="power-mode-note" data-mode-note></p><div class="power-mode-panel" data-mode-panel="multiple" ${mode!=="multiple"?"hidden":""}><div class="power-slot-grid">${cards(multi)}</div></div><div class="power-mode-panel" data-mode-panel="single" ${mode!=="single"?"hidden":""}><div class="power-slot-grid">${cards(single)}</div></div></section>`;
  }).join("");
  host.addEventListener("change",event=>{
    const radio=event.target.closest('input[type="radio"][name^="power-mode-"]');if(!radio)return;
    const groupId=radio.name.replace("power-mode-","");
    try{const modes=JSON.parse(localStorage.getItem(powerModeStorageKey)||"{}");modes[groupId]=radio.value;localStorage.setItem(powerModeStorageKey,JSON.stringify(modes));}catch{}
    updatePowerModeView(groupId);
  });
  powerGroups.forEach(group=>updatePowerModeView(group.id));
}
function updatePowerModeView(groupId){
  const root=document.querySelector(`[data-power-group="${groupId}"]`);if(!root)return;
  const mode=root.querySelector(`input[name="power-mode-${groupId}"]:checked`)?.value||"multiple";
  root.querySelectorAll("[data-mode-panel]").forEach(panel=>panel.hidden=panel.dataset.modePanel!==mode);
  const inactive=powerSlots.filter(slot=>slot.areaKey===groupId&&(mode==="single"?!slot.single:slot.single)).map(slot=>({slot,doc:currentSlotDocument(slot)})).filter(item=>item.doc);
  root.querySelector("[data-mode-note]").textContent=inactive.length?`別の登録方法にも資料があります（${inactive.map(item=>`${item.slot.region}：${item.doc.name}`).join("、")}).これらの資料も企画検索の対象です。`:"登録したファイル名は各項目に表示されます。";
}
renderPowerSlotGroups();
function removeOrphanedProjectPages(){
  const sourceIds=new Set(localDocuments.map(doc=>doc.id));
  try{
    const saved=JSON.parse(localStorage.getItem(generatedStorageKey)||"[]");
    const keep=ref=>sourceIds.has(ref.docId);
    const kept=filterReferences(saved,keep);
    if(kept.length!==saved.length)localStorage.setItem(generatedStorageKey,JSON.stringify(kept));
    const keptIds=new Set(kept.map(record=>record.id));
    state.records=uniqueProjects(filterReferences(state.records,keep)
      .filter(record=>!record.localReferences.length||keptIds.has(record.id)));
  }catch(error){console.warn("保存済み企画ページを確認できませんでした",error);}
}
async function indexUnindexedWiringPdfs(){
  const parser=await window.FestivalPdfImportReady;
  for(const doc of localDocuments.filter(item=>item.type==="配線図"&&!Array.isArray(item.pageTexts))){
    try{
      const info=await parser.inspectPdf(doc.blob);
      doc.pageCount=info.pageCount;doc.pageTexts=info.pages;doc.terms=info.text;
      const {url,local,...saved}=doc;
      await dbAction("readwrite","put",saved);
    }catch(error){console.warn(`配線図「${doc.name}」の再読み取りに失敗しました`,error);}
  }
}
async function loadLocalDocuments() {
  try {
    const documents=await dbAction("readonly","getAll");
    localDocuments.forEach(d=>d.url&&URL.revokeObjectURL(d.url));
    localDocuments.splice(0,localDocuments.length,...documents.map(d=>({
      ...d,local:true,url:URL.createObjectURL(d.blob)
    })));
    await indexUnindexedWiringPdfs();
  } catch(error) {
    if(uploadStatus)uploadStatus.textContent="端末保存を使えません。HTTPSで公開したアプリを開き、保存設定を確認してください。";
    console.warn(error);
    renderUploadSlots();
    return;
  }
  removeOrphanedProjectPages();
  renderUploadSlots();
  render();
}
function mergeGeneratedRecords(baseRecords) {
  try {
    const original=JSON.parse(localStorage.getItem(generatedStorageKey)||"[]");
    const saved=uniqueProjects(original);

    const replaced=new Set(saved.map(record=>`${record.area}|${record.projectNumber}`));
    const byId=new Map(saved.map(record=>[record.id,record]));
    state.records=uniqueProjects([...baseRecords.filter(record=>!replaced.has(`${record.area}|${record.projectNumber}`)),...byId.values()]);
  } catch { state.records=baseRecords; }
}
document.querySelector("#projects-tab")?.addEventListener("click",()=>{document.querySelector("#project-search").hidden=false;document.querySelector("#document-search").hidden=true;document.querySelector("#results").hidden=false;document.querySelector("#projects-tab").classList.add("active");document.querySelector("#documents-tab").classList.remove("active");});
document.querySelector("#documents-tab")?.addEventListener("click",()=>{document.querySelector("#project-search").hidden=true;document.querySelector("#document-search").hidden=false;document.querySelector("#results").hidden=true;document.querySelector("#documents-tab").classList.add("active");document.querySelector("#projects-tab").classList.remove("active");loadLocalDocuments();});
let registering=false;
async function saveSlot(item,oldIds,records){
  const previous=localStorage.getItem(generatedStorageKey);
  let next=null;
  if(records){
    const replaced=new Set([item.id,...oldIds]);
    const retained=filterReferences(JSON.parse(previous||"[]"),ref=>!replaced.has(ref.docId));
    next=JSON.stringify([...retained,...records]);
  }
  const db=await dbReady;
  await new Promise((resolve,reject)=>{
    const tx=db.transaction("documents","readwrite");
    const store=tx.objectStore("documents");
    let failure,updated=false;
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>{
      try{
        if(updated&&localStorage.getItem(generatedStorageKey)===next){
          if(previous===null)localStorage.removeItem(generatedStorageKey);
          else localStorage.setItem(generatedStorageKey,previous);
        }
      }finally{reject(failure||tx.error||new Error("資料を保存できませんでした。"))}
    };
    for(const id of oldIds)store.delete(id);
    // Abort the PDF replacement if the project index cannot be saved.
    store.put(item).onsuccess=()=>{
      if(!records)return;
      try{
        if(localStorage.getItem(generatedStorageKey)!==previous)throw Error("別の画面で資料が変更されました。開き直してください。");
        localStorage.setItem(generatedStorageKey,next);
        updated=true;
      }catch(error){failure=error;tx.abort()}
    };
  });
  if(records){
    mergeGeneratedRecords(baseData);
    if(!localStorage.getItem(versionKey)){
      try{localStorage.setItem(versionKey,layoutKey())}catch{/* Recheck the layout on next launch. */}
    }
  }
}

function recordsFromSheet(projects,item){
  return projects.map(p=>{
    p.localReferences[0].docId=item.id;
    p.region=item.region||"";
    p.id=item.id+"-page-"+p.sourcePage;
    return p;
  });
}

document.querySelectorAll(".slot-file-input").forEach(input=>input.addEventListener("change",async event=>{
  const file=input.files[0];
  const slot=uploadSlots.find(item=>item.id===input.dataset.slot);
  input.value="";
  if(!file||!slot||registering||refreshing)return;
  const existing=currentSlotDocument(slot);
  if(existing&&!window.confirm(`「${existing.name}」を「${file.name}」に差し替えます。よろしいですか？`)){
    uploadStatus.textContent="差し替えを取り消しました。登録済みの資料は変更されていません。";
    return;
  }
  registering=true;
  const controls=document.querySelectorAll('.slot-file-input:enabled, #power-slot-groups input[type="radio"]:enabled, #refresh-data:enabled');
  controls.forEach(control=>control.disabled=true);
  const slotId=`slot:${slot.id}`;
  const oldIds=slotDocuments(slot).filter(doc=>doc.id!==slotId).map(doc=>doc.id);
  const item={id:slotId,slotId:slot.id,name:file.name,type:slot.type,area:slot.area,region:slot.region||"",blob:file,local:true,updatedAt:Date.now()};
  try{
    if(!/\.pdf$/i.test(file.name))throw new Error("PDFファイルを選んでください。");
    uploadStatus.textContent=`${slot.type}（${slot.area}）を読み取っています…`;
    const parser=await window.FestivalPdfImportReady;
    if(!parser)throw new Error("PDFの読み取りにはHTTPSで開いたアプリが必要です。");
    let records=null;
    if(slot.type==="電力シート"){
      await Sopo.ready;
      const {projects,pageCount}=await parser.extractPowerSheet(file,slot.areaKey);
      if(!projects.length)throw new Error("企画情報のあるページが見つかりません。文字情報のある電力シートPDFを選んでください。");
      if(projects.some(p=>p.area!==slot.areaKey))throw new Error(`${slot.area}の電力シートを選んでください。`);
      item.pageCount=pageCount;
      records=recordsFromSheet(projects,item);
    }else{
      const info=await parser.inspectPdf(file);
      item.pageCount=info.pageCount;
      item.terms=info.text;
      item.pageTexts=info.pages;
    }
    await saveSlot(item,oldIds,records);
    await loadLocalDocuments();
    const result=`${slot.type}（${slot.area}）に「${file.name}」を${existing?"差し替えました":"登録しました"}。`;
    uploadStatus.textContent=result+(records?`${records.length}件の企画ページを作成しました。`:"");
    notice(syncLabel()+" ｜ "+state.records.length+"件");
  }catch(error){
    uploadStatus.textContent="登録できませんでした。"+(error.message||"端末の保存領域を確認してください。");
  }finally{
    registering=false;
    controls.forEach(control=>control.disabled=false);
  }
}));

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}

async function renderPdfViews() {
  const parser=await window.FestivalPdfImportReady;
  for(const container of document.querySelectorAll(".pdf-page-list")){
    const pages=container.dataset.pages.split(",").map(Number).filter(Number.isFinite);
    const hitPages=container.dataset.hitPages.split(",").map(Number).filter(Number.isFinite);
    try{
      await parser.renderPdfPages(container.dataset.pdfSrc,pages,container,{allPages:container.dataset.allPages==="true",hitPages,viewerId:container.dataset.viewerId});
      const nodes=[...container.querySelectorAll(".pdf-page-item")];
      if(!nodes.length)continue;
      const nav=document.createElement("nav");nav.className="pdf-page-controls";nav.setAttribute("aria-label","PDFページ操作");
      const previous=document.createElement("button");previous.type="button";previous.className="pdf-page-arrow";previous.textContent="‹ 前";
      const numbers=document.createElement("div");numbers.className="pdf-page-numbers";
      const next=document.createElement("button");next.type="button";next.className="pdf-page-arrow";next.textContent="次 ›";
      nav.append(previous,numbers,next);container.before(nav);
      let active=Math.max(0,nodes.findIndex(node=>hitPages.includes(Number(node.dataset.page))));
      const showPage=index=>{
        active=Math.max(0,Math.min(nodes.length-1,index));
        nodes.forEach((node,i)=>{node.hidden=i!==active;});
        numbers.replaceChildren();
        const current=nodes[active].dataset.page;
        for(const node of nodes){
          const button=document.createElement("button");button.type="button";button.className="pdf-page-number";
          button.textContent=node.dataset.page;button.setAttribute("aria-label",`${node.dataset.page}ページへ`);
          if(hitPages.includes(Number(node.dataset.page)))button.classList.add("is-hit");
          button.setAttribute("aria-current",node===nodes[active]?"page":"false");
          button.addEventListener("click",()=>showPage(nodes.indexOf(node)));numbers.append(button);
        }
        previous.disabled=active===0;next.disabled=active===nodes.length-1;
        nav.setAttribute("aria-label",`PDFページ操作、現在${current}ページ`);
      };
      previous.addEventListener("click",()=>showPage(active-1));next.addEventListener("click",()=>showPage(active+1));
      showPage(active);
    }
    catch(error){container.textContent="このPDFをページ表示できませんでした。PDFファイルを登録し直してみてください。";console.warn(error);}
  }
  document.querySelectorAll(".pdf-page-jump").forEach(button=>button.addEventListener("click",()=>{
    const target=document.getElementById(button.dataset.target);if(!target)return;
    const container=target.closest(".pdf-page-list");
    if(container)container.scrollTo({left:target.offsetLeft,behavior:"smooth"});
    else target.scrollIntoView({behavior:"smooth",inline:"start",block:"nearest"});
  }));
}

const filters=createFilters({input,state,results,render,safe,powerCategory});
let resolved=[];
function warning(record){
  if(record.matchWarning)return '<p class="conflict">照合を保留しています。'+safe(record.matchWarning)+'</p>';
  const labels={projectName:"企画名",organization:"団体名",location:"実施場所",tentNumber:"テント番号",controlRoom:"控室",approvedPower:"使用電力",powerDetails:record.area==="indoor"?"使用系統":"使用電ドラ",region:"資料エリア",otherText:"補足",...record.fieldLabels};
  return record.conflicts.map(({key,local,shared})=>{
    const display=v=>safe((key==="approvedPower"?formatApprovedPower(v):v)||"なし");
    return '<p class="conflict"><strong>'+safe(labels[key]||key)+'が競合しています</strong><br>設定：'+display(shared)+' ／ 電力シート：'+display(local)+'</p>';
  }).join("");
}
function render() {
  filters.reset();
  const cfg=ProjectTools.config(Sopo.active);
  const {matches}=ProjectTools.reconcile(state.records,cfg);
  resolved=state.records.map(p=>ProjectTools.effective(p,cfg,matches.get(p)));
  filters.migrate(resolved);
  const detailId = new URLSearchParams(location.search).get("project") || location.hash.match(/^#project=(.*)$/)?.[1] || location.hash.match(/^#\/project\/([^/?#]+)$/)?.[1];
  if (detailId) { renderDetail(decodeURIComponent(detailId)); return; }
  renderList();
}

function renderList() {
  if (!input) return;
  const q = normalize(input.value);
  const allRecords=resolved;
  const found=filters.filter(allRecords).filter(record=>!q||searchable(record).includes(q));
  if (status) status.textContent = q ? `${found.length}件見つかりました` : `${found.length}件を表示しています。語句を入力して検索してください。`;
  if (!results) return;
  if (!found.length) {
    results.innerHTML = '<div class="empty">一致する企画はありません。番号やキーワードを変えてみてください。</div>';
    return;
  }
  results.innerHTML = found.map(record => {
    const areaLabel = record.area === "indoor" ? "屋内" : "屋外";
    const heading = record.projectName || "名称未確認の資料";
    const meta=basicRows(record).map(([label,value,id])=>{
      const power=id==="approvedPower";
      return `<span${power?' class="power-reading"':""}>${label}：${safe(power?formatApprovedPower(value):value)}</span>`;
    }).join("　 ·  ");
    return `<article class="card${isLargePowerProject(record)?" power-card-high":""}"><div class="project-heading"><h2><span class="badge ${record.area === "outdoor" ? "outdoor" : ""}">${areaLabel}</span> <a class="title-link" href="project.html#project=${encodeURIComponent(record.id)}">${safe(heading)}</a></h2>${filters.flagsHtml(record)}</div>${warning(record)}<p class="meta">${meta}</p><a class="detail-link" href="project.html#project=${encodeURIComponent(record.id)}">企画ページを開く →</a></article>`;
  }).join("");
}

function renderDetail(id) {
  const record=resolved.find(item=>item.id===id);
  if (!record) { if (results) results.innerHTML = '<div class="empty">企画が見つかりませんでした。</div><a class="back-link" href="search.html">← 一覧に戻る</a>'; if (status) status.textContent = ""; return; }
  if (status) status.textContent = "企画ページ";
  const areaLabel = record.area === "indoor" ? "屋内" : "屋外";
  const controlRoom=record.controlRoom||String(record.otherText||"").match(/控室\s*([^。\n]+)/)?.[1]||"";
  const fields = detailFields(record);
  if(record.area==="indoor"&&record.circuits.length)fields.push(["判定した系統",record.circuitLines,"circuitLines"]);
  for(const a of ProjectTools.config(Sopo.active).attributes){
    if(record.attributes[a.id])fields.push([a.name,record.attributes[a.id].join("、")||"なし"]);
  }
  const docs = new Map();
  for (const ref of record.references || []) {
    const key = `${ref.label}|${ref.file}`;
    if (!docs.has(key)) docs.set(key, { label: ref.label, file: ref.file, pages: [], isWiring:String(ref.label||"").includes("配線図"), allPages:String(ref.label||"").includes("配線図") });
    if (!docs.get(key).pages.includes(Number(ref.page) || 1)) docs.get(key).pages.push(Number(ref.page) || 1);
  }
  for (const ref of record.localReferences || []) {
    const source=localDocuments.find(doc=>doc.id===ref.docId);
    if(!source) continue;
    const key=`${ref.label}|local:${ref.docId}`;
    if(!docs.has(key)) docs.set(key,{label:ref.label,local:true,url:source.url,pages:[],pageStart:ref.pageStart,pageEnd:ref.pageEnd,pageCount:source.pageCount||ref.pageEnd});
    for(let page=ref.pageStart;page<=ref.pageEnd;page++) docs.get(key).pages.push(page);
  }
  const outdoorHasRoom=record.area==="outdoor"&&Boolean(controlRoom.trim())&&!/^(なし|無|-)$/u.test(controlRoom.trim());
  const expectedWiringAreas=outdoorHasRoom?["屋外","屋内"]:[record.area==="indoor"?"屋内":"屋外"];
  const localWires=localDocuments.filter(doc=>doc.type==="配線図"&&["全エリア",...expectedWiringAreas].includes(doc.area));
  const staticWiring=(record.references||[]).filter(ref=>String(ref.label||"").includes("配線図"));
  const missingWiringAreas=expectedWiringAreas.filter(area=>!localWires.some(doc=>doc.area===area||doc.area==="全エリア")&&!staticWiring.some(ref=>String(ref.label||"").includes(area)||!String(ref.label||"").match(/屋内|屋外/)));
  const wireNotice=missingWiringAreas.length?`<p class="empty">${safe(missingWiringAreas.join("・"))}の配線図PDFが登録されていません。</p>`:"";
  for(const wire of localWires){
    let selection=wiringPageSelection(record.projectName,wire.pageTexts||[],wire.pageCount);
    if(!selection.matchedPages.length&&record.sourceName!==record.projectName)selection=wiringPageSelection(record.sourceName,wire.pageTexts||[],wire.pageCount);
    const key=`配線図|local:${wire.id}`;
    if(!docs.has(key))docs.set(key,{label:`配線図 · ${wire.area}`,local:true,url:wire.url,pages:selection.displayPages,matchedPages:selection.matchedPages,pageCount:wire.pageCount||1,allPages:true,isWiring:true,searchFailed:!(wire.pageTexts||[]).length,unmatched:selection.fallback});
  }
  const fieldHtml = rows=>rows.map(([label, value, id]) => {
    const output=id==="circuitLines" ? value.map(line=>`<div>${safe(line)}</div>`).join("") : id==="approvedPower" ? `<span class="power-reading">${safe(formatApprovedPower(value))}</span>` : safe(value);
    return `<div class="detail-field"><dt>${safe(label)}</dt><dd>${output}</dd></div>`;
  }).join("");
  const docHtml = [...docs.values()].map((doc, index) => {
    const first = doc.pages.length ? Math.min(...doc.pages) : 1;
    const matchedPages = doc.matchedPages || (doc.isWiring ? doc.pages : []);
    const pages = doc.isWiring ? doc.searchFailed ? "企画名を検索できませんでした。前後の矢印で配線図全体を確認できます。" : matchedPages.length ? `企画名が見つかったページ：${matchedPages.join("、")}。前後の矢印で全ページを確認できます。` : `企画名は見つかりませんでした。配線図全体（${doc.pageCount||"全"}ページ）を表示します。` : doc.pages.length ? `参照ページ：${doc.pages.sort((a,b) => a-b).join("、")}` : "";
    const href=doc.local?doc.url:`data/${safe(doc.file)}`;
    const nativePdfLink=doc.isWiring?`<a class="open-pdf" href="${safe(href)}" target="_blank" rel="noopener">配線図PDFを別タブで開く ↗</a>`:"";
    const viewerId=`pdf-viewer-${index}`;
    const jumpPages=doc.isWiring?matchedPages:doc.pages;
    return `<section class="document-panel"><h3>${safe(doc.label)}</h3><p class="page-links">${pages}</p>${nativePdfLink}<div class="pdf-page-list" data-pdf-src="${safe(href)}" data-pages="${doc.allPages?"":doc.pages.join(",")}" data-all-pages="${doc.allPages?"true":"false"}" data-hit-pages="${matchedPages.join(",")}" data-viewer-id="${viewerId}"></div></section>`;
  }).join("") || '<p class="empty">この企画の関連PDFはまだ登録されていません。</p>';
  if (results) results.innerHTML = `<a class="back-link" href="search.html">← 検索一覧に戻る</a><article class="card detail-card"><div class="project-heading"><h2><span class="badge ${record.area === "outdoor" ? "outdoor" : ""}">${areaLabel}</span> ${safe(record.projectName || "名称未確認の企画")}</h2>${filters.flagsHtml(record)}</div>${warning(record)}<h3 class="info-heading">基本情報</h3><dl class="detail-fields">${fieldHtml(fields.slice(0,basicFields.length))}</dl></article><article class="card supplementary-card"><h3 class="info-heading">補足情報</h3><dl class="detail-fields">${fieldHtml(fields.slice(basicFields.length))}</dl>${record.otherText ? `<p class="detail-note">${safe(record.otherText)}</p>` : ""}</article><h2 class="section-heading">関連資料</h2>${wireNotice}${docHtml}`;
  renderPdfViews();
}

input?.addEventListener("input", render);
document.querySelector("#clear")?.addEventListener("click", () => { if (input) { input.value = ""; input.focus(); render(); } });
document.querySelectorAll(".filter").forEach(button => button.addEventListener("click", () => {
  state.filter = button.dataset.filter;
  document.querySelectorAll(".filter").forEach(b => { const active = b === button; b.classList.toggle("active", active); b.setAttribute("aria-pressed", String(active)); });
  render();
}));
window.addEventListener("hashchange", render);
const syncNotice=document.getElementById("sync-notice");
const manual=document.getElementById("refresh-data");
const versionKey=Sopo.key+":read-layout-v2";
const layoutKey=()=>JSON.stringify([Sopo.active.indoor,Sopo.active.outdoor]);
let refreshing=false,baseData=[];
function notice(text,error=false){
  if(syncNotice){syncNotice.textContent=text;syncNotice.classList.toggle("sync-problem",error)}
  if(manual)manual.disabled=refreshing;
}
function syncLabel(){
  const version=Sopo.active===Sopo.published?(Sopo.published.savedAt?formatSettingsVersion(Sopo.published.savedAt):"初期設定"):"この端末で試用中";
  return [navigator.onLine?"":"オフライン",version,Sopo.warning].filter(Boolean).join(" ｜ ");
}
async function refreshData(force=false){
  if(refreshing)return;
  if(registering)return;
  refreshing=true;
  const controls=[...document.querySelectorAll(".slot-file-input")].filter(x=>!x.disabled);
  controls.forEach(x=>x.disabled=true);
  let final="";
  try{
    notice("設定を確認しています…");
    await Sopo.ready;
    if(force){
      await Sopo.sync();
      if(navigator.onLine&&navigator.serviceWorker)navigator.serviceWorker.getRegistration().then(r=>r?.update()).catch(()=>{});
    }
    const signature=layoutKey();
    const docs=localDocuments.filter(d=>d.type==="電力シート"||force&&d.type==="配線図");
    if(!docs.length||(!force&&localStorage.getItem(versionKey)===signature)){
      final=syncLabel()+" ｜ "+state.records.length+"件";return;
    }
    const previous=localStorage.getItem(generatedStorageKey);
    const saved=JSON.parse(previous||"[]");
    const parser=await window.FestivalPdfImportReady;
    const records=[],wires=[];
    for(const [i,d] of docs.entries()){
      notice("資料を再読み取り中 "+(i+1)+" / "+docs.length+"　"+d.name);
      if(d.type==="配線図"){
        const info=await parser.inspectPdf(d.blob);
        wires.push([d,{pageCount:info.pageCount,pageTexts:info.pages,terms:info.text}]);continue;
      }
      const area=d.area==="屋内"?"indoor":"outdoor";
      const out=await parser.extractPowerSheet(d.blob,area,Sopo.active[area]);
      const expected=saved.filter(r=>r.localReferences?.some(ref=>ref.docId===d.id));
      if(!out.projects.length||out.projects.some(p=>p.area!==area)||
         expected.some(r=>!out.projects.some(p=>p.sourcePage===r.localReferences.find(ref=>ref.docId===d.id).pageStart))){
        throw Error(d.name+" の登録済みページを読み取れません。読み取り範囲を確認してください。");
      }
      records.push(...recordsFromSheet(out.projects,d));
    }
    const stillCurrent=await dbAction("readonly","getAll");
    if(previous!==localStorage.getItem(generatedStorageKey)||stillCurrent.length!==localDocuments.length||
      localDocuments.some(d=>!stillCurrent.some(x=>x.id===d.id&&x.updatedAt===d.updatedAt)))throw Error("別の画面で資料が変更されました。再度開いてください。");
    if(wires.length){
      const db=await dbReady;
      await new Promise((resolve,reject)=>{
        const tx=db.transaction("documents","readwrite");
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
        for(const [doc,info] of wires){
          const {url,local,...data}=doc;tx.objectStore("documents").put({...data,...info});
        }
      });
      for(const [doc,info] of wires)Object.assign(doc,info);
    }
    if(docs.some(d=>d.type==="電力シート")){
      localStorage.setItem(generatedStorageKey,JSON.stringify(records));
      mergeGeneratedRecords(baseData);
    }
    localStorage.setItem(versionKey,signature);
    final=syncLabel()+" ｜ "+state.records.length+"件を再読み取りしました。";
  }catch(e){
    notice("更新できませんでした。前の企画情報を表示します。"+e.message,true);
  }finally{
    refreshing=false;
    controls.forEach(x=>x.disabled=false);
    if(manual)manual.disabled=false;
    if(final)notice(final);
    render();
  }
}
manual?.addEventListener("click",()=>refreshData(true));

async function startup(){
  try{
    const data=window.FESTIVAL_DATA||await (await fetch("data/data.json")).json();
    baseData=data.records;
    mergeGeneratedRecords(baseData);
    await loadLocalDocuments();
    if(location.protocol!=="file:")await refreshData();
    else render();
  }catch(e){if(status)status.textContent="検索データを読み込めません。";console.error(e)}
}
startup();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("service-worker.js", { updateViaCache: "none" }).then(() => {
    let refreshed=false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!refreshed) { refreshed=true; location.reload(); }
    });
  }).catch(console.warn));
}
}

if (typeof module !== "undefined") module.exports = { filterReferences, powerCategory, detailFields, normalize, formatApprovedPower, isHighApprovedPower, isLargePowerProject, searchable, matchPdfPages, wiringPageSelection, uniqueProjects };
