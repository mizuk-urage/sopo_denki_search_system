import {sendSettings,historyList,readVersion,filename} from "./settings-history.js";
import {setupOverview} from "./admin-overview.js";
import {makeEditor} from "./project-editor.js";
import {unlock} from "./token-store.js";
import * as pdfjs from "./vendor/pdfjs/pdf.min.js";
import "./pdf-import.js";

const $=id=>document.getElementById(id);
function el(tag,text,parent){
  const node=document.createElement(tag);
  node.textContent=text;
  parent.append(node);
  return node;
}
function button(parent,text,action){
  const b=el("button",text,parent);
  b.onclick=action;
  return b;
}
function status(message,error=false){
  $("status").textContent=message;
  $("status").classList.toggle("error",error);
}
const reader=await window.FestivalPdfImportReady;
await Sopo.ready;
const {defaults,validate,key}=Sopo;
let {active,published}=Sopo;
let draft=structuredClone(active), applied=active, dirty=false;
let area="indoor", selected="projectName";
const template=()=>draft[area];
const field=()=>template().fields.find(f=>f.id===selected);
const required=id=>["projectName","projectNumber"].includes(id);
const samples={indoor:{},outdoor:{}};
const sample=()=>samples[area];
const prefix="globalThis.sopoPublishedSettings = ";
function version(){
  $("version").textContent=(applied!==published?"端末で試用中 ｜ 公開版 ":published===defaults?"初期設定 ":"公開設定 ")+formatSettingsVersion(published.savedAt);
}
function changed(){
  dirty=true;
  status("未適用の変更があります。保存するには「この端末に適用」を押してください。");
  $("report").replaceChildren();
}
function serialize(settings){return JSON.stringify(settings)+"\n"}
function parseSettings(text){
  const raw=text.trim();
  return JSON.parse(raw.startsWith(prefix)?raw.slice(prefix.length).replace(/;$/,""):raw);
}
function setupHistory(){
  const list=$("history-list"),reload=$("history-refresh"),load=$("history-load"),note=$("history-note");
  const group=$("key-history");
  let versions=[],revision=0,loading=false;
  async function update(){
    const id=++revision;
    const selected=versions[Number(list.value)]?.sha;
    const useDefaults=list.value==="defaults";
    group.replaceChildren();
    versions=[];
    list.value="defaults";
    if(!navigator.onLine){
      note.textContent="オフラインです。デフォルト設定はそのまま読み込めます。";
      return;
    }
    note.textContent="key の履歴を取得中…";
    try{
      const files=await historyList();
      if(id!==revision)return;
      versions=files;
      group.replaceChildren(...files.map((f,i)=>new Option(f.label,String(i))));
      const index=files.findIndex(f=>f.sha===selected);
      if(!useDefaults&&index>=0)list.value=String(index);
      note.textContent=files.length?"key の履歴は新しい順です。日時は日本時間です。":"key に保存された設定はありません。";
    }catch(e){if(id===revision)note.textContent="履歴を取得できません。"+e.message}
  }
  reload.onclick=update;
  load.onclick=async()=>{
    if(loading)return;
    const builtin=list.value==="defaults";
    const version=versions[Number(list.value)];
    if(!builtin&&!version)return;
    const label=list.selectedOptions[0].text;
    if(!confirm(label+" を編集画面に読み込みますか？\n編集中の内容は置き換わります。公開中の設定は変わりません。"))return;
    const id=revision;
    loading=list.disabled=load.disabled=reload.disabled=true;
    note.textContent="設定を確認中…";
    try{
      const data=builtin?defaults:await readVersion(version);
      if(id!==revision||$("share").hidden)return;
      setDraft(data);
      note.textContent="読み込み済み　"+label;
    }catch(e){note.textContent="設定を読み込めません。"+e.message}
    finally{loading=list.disabled=load.disabled=reload.disabled=false}
  };
  return update;
}
function setDraft(data){
  draft=structuredClone(data);
  selected="projectName";
  refresh();changed();
  status("設定を読み込みました。各タブで確認し、「この端末に適用」を押してください。共有する場合はその後にアップロードします。");
}
function setupPublishing(updateHistory){
  window.addEventListener("pagehide",()=>{$("publish-password").value=""});
  const dialog=$("publish-dialog"),input=$("publish-password"),submit=$("confirm-publish"),message=$("publish-message");
  $("publish").onclick=()=>{
    if(dirty||!applied.savedAt)return status("先に「この端末に適用」で変更を保存してください。",true);
    if(!isSecureContext||!navigator.onLine)return status("公開にはオンラインのHTTPSまたはlocalhostが必要です。",true);

    const list=$("change-list"),edits=ProjectTools.config(applied).changes;
    list.querySelector("summary").textContent="公開する企画修正・割り当て "+Object.keys(edits).length+"件（原本の企画名と修正前の値も公開されます）";
    list.querySelector("pre").textContent=JSON.stringify(edits,null,2);
    list.open=Object.keys(edits).length>0;
    $("publish-version").textContent="現在の公開版　"+formatSettingsVersion(published.savedAt);
    $("version-name").value="";message.textContent="";input.value="";submit.disabled=false;dialog.showModal();
  };
  $("cancel-publish").onclick=()=>dialog.close();
  dialog.onclose=()=>{input.value=""};
  dialog.oncancel=e=>{if($("cancel-publish").disabled)e.preventDefault()};
  input.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)submit.click()};
  submit.onclick=async()=>{
    const password=input.value;
    input.value="";
    if(!password){message.textContent="公開用パスワードを入力してください。";return}
    submit.disabled=$("cancel-publish").disabled=true;
    message.textContent="パスワードを確認しています…";
    try{
      let token;
      const envelope=await fetch("./publish-key.json",{cache:"no-store",redirect:"error"});
      if(!envelope.ok)throw Error("暗号化ファイルがありません。アプリを更新してください。");
      try{token=await unlock(await envelope.text(),password)}
      catch{throw Error("公開用パスワードが違うか、暗号化ファイルが古い可能性があります。")}
      message.textContent="GitHubの設定を確認しています…";
      const result=await sendSettings(token,validate(applied),$("version-name").value);
      Sopo.remember(result.data);
      applied=published=result.data;
      version();
      dialog.close();status(result.message);updateHistory();
    }catch(e){
      message.textContent=e instanceof TypeError||e.name==="TimeoutError"?"通信を確認できません。再試行前にGitHubの更新状況を確認してください。":e.message;
      submit.disabled=false;
    }finally{$("cancel-publish").disabled=false}
  };
}
const editor=makeEditor({draft:()=>draft,changed,el,button,sources,showProof,status});
function start(){
  const updateHistory=setupHistory();
  setupPublishing(updateHistory);
  $("gate").hidden=true;
  $("editor").hidden=false;
  version();
  status(Sopo.warning||"編集内容はこの端末だけで確認できます。配布の手順は「設定の共有」にあります。");
  const tabs=[...document.querySelectorAll("nav [data-tab]")];
  const showOverview=setupOverview(()=>draft,id=>openTab(id,true));
  function openTab(id,focus=false){
    for(const tab of tabs){
      const shown=tab.dataset.tab===id;
      $(tab.dataset.tab).hidden=!shown;
      tab.classList.toggle("active",shown);
      tab.setAttribute("aria-pressed",String(shown));
      if(shown&&focus)tab.focus({preventScroll:true});
    }
    if(id==="share")updateHistory();
    if(id==="overview")showOverview();
    if(id==="projects")editor.open();
    window.scrollTo(0,0);
  }
  for(const tab of tabs)tab.onclick=()=>openTab(tab.dataset.tab);
  openTab("overview");
  window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true}};
  $("apply").onclick=()=>{
    try{
      validate(draft);
      const next=structuredClone(draft);
      next.savedAt=new Date().toISOString();
      localStorage.setItem(key,JSON.stringify({base:published.savedAt,settings:next}));
      applied=next; dirty=false; version();
      status("この端末に適用しました。開いている検索・使い方画面は再読み込みしてください。");
    }catch(e){status("保存できません。"+e.message,true)}
  };
  $("download").onclick=()=>{
    if(dirty||!applied.savedAt) return status("先に「この端末に適用」で設定を保存してください。",true);
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([serialize(applied)],{type:"application/json"}));
    link.download=filename(applied); link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  $("upload").onchange=async e=>{
    const file=e.target.files[0]; e.target.value="";
    if(!file||dirty&&!confirm("編集中の内容を置き換えますか？"))return;
    try{
      const data=parseSettings(await file.text());
      setDraft(data===null?defaults:validate(data));
    }catch(err){status("設定を読み込めません。"+err.message,true)}
  };
  $("revert").onclick=()=>{
    if(!confirm("編集中の変更とこの端末の試用設定を破棄し、公開設定に戻しますか？"))return;
    try{ localStorage.removeItem(key); dirty=false; location.reload() }
    catch(e){status(e.message,true)}
  };
  $("area").onchange=e=>{area=e.target.value;selected="projectName";refreshSheet()};
  for(const id of ["enabled","follow","marker"]) $(id).oninput=e=>{
    template()[id]=id==="marker"?e.target.value:e.target.checked;
    changed(); render();
  };
  $("label").oninput=e=>{field().label=e.target.value;edit()};
  $("add").onclick=()=>add();
  $("copy").onclick=()=>add(field());
  $("remove").onclick=()=>{
    if(required(selected)||!confirm("選択した枠を削除しますか？"))return;
    template().fields=template().fields.filter(f=>f.id!==selected);
    selected="projectName";edit();
  };
  $("restore").onchange=e=>{
    const original=defaults[area].fields.find(f=>f.id===e.target.value);
    if(original){template().fields.push({...original});selected=original.id;edit()}
  };
  $("reset").onclick=()=>{
    if(!confirm("選択中の種類の読み取り設定を初期化しますか？"))return;
    draft[area]=structuredClone(defaults[area]);selected="projectName";changed();refreshSheet();
  };
  for(const [id,bottom] of [["anchor",false],["bottom-anchor",true]]){
    const input=$(id);
    let reference;
    input.onfocus=()=>{reference=input.value.trim()?null:currentOffset(field())};
    input.oninput=()=>updateAnchor(bottom,reference);
  }
  for(const [k,title] of Object.entries({x:"左",y:"上",dx:"横の距離",dy:"縦の距離",w:"幅",h:"高さ",bottomGap:"下端距離"})){
    const label=el("label",title,$("coords")),input=el("input","",label);
    input.type="number"; input.id="coord-"+k; input.title="ページの幅・高さを1000とした基準位置";
    input.onchange=()=>{
      const f=field();
      f[k]=Math.max(-1000,Math.min(1000,Math.round(input.valueAsNumber||0)));
      if(f.anchor){
        f.w=Math.max(5,f.w);f.h=Math.max(5,f.h);
        clamp(f);
      }else clamp(f,k==="w"||k==="h");
      edit();
    };
  }
  $("pdf").onchange=async e=>{
    const file=e.target.files[0];e.target.value="";
    if(!file)return;
    const target=sample(),token=target.token=Symbol();
    status("テンプレートを開いています…");
    try{
      const pdf=await openPdf(file);
      if(token!==target.token){pdf.destroy();return}
      target.pdf?.destroy();
      Object.assign(target,{pdf,file,page:null,content:null,canvas:null});
      await showPage(1,target);
      status("テンプレートを開きました。枠の位置と読み取り結果を確認してください。");
    }catch(err){status("PDFを開けません。"+err.message,true)}
  };
  $("prev").onclick=()=>showPage(sample().number-1);
  $("next").onclick=()=>showPage(sample().number+1);
  $("page").onchange=()=>showPage($("page").valueAsNumber);
  $("test").onclick=test;
  $("registered").onclick=inspectRegistered;
  $("dismiss").onclick=()=>$("inspection").close();
  $("inspection").onclose=()=>{runId++;$("sheets").replaceChildren()};
  $("only-missing").onchange=filterRows;
  $("back-report").onclick=()=>$("original").close();
  $("original").onclose=()=>{proofId++;$("proof").replaceChildren()};
  refresh();
}
function refresh(){editor.reset();refreshSheet();rules();guideForm()}
function refreshSheet(){
  $("enabled").checked=template().enabled;
  $("follow").checked=template().follow;
  $("marker").value=template().marker;
  $("report").replaceChildren();
  const s=sample();
  $("filename").textContent=s.file?.name||"未選択";
  $("page").value=s.number||1;
  $("pages").textContent="/ "+(s.pdf?.numPages||"–");
  $("prev").disabled=!s.page||s.number===1;
  $("next").disabled=!s.page||s.number===s.pdf.numPages;
  $("page").disabled=$("test").disabled=!s.page;
  const canvas=document.querySelector("canvas");
  canvas.width=s.canvas?.width||707;canvas.height=s.canvas?.height||1000;
  if(s.canvas)canvas.getContext("2d").drawImage(s.canvas,0,0);
  render();
}
async function openPdf(file){
  return pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),
    cMapUrl:new URL("./vendor/pdfjs/cmaps/",import.meta.url).href,cMapPacked:true,
    standardFontDataUrl:new URL("./vendor/pdfjs/standard_fonts/",import.meta.url).href,useWorkerFetch:false}).promise;
}
async function paintPage(page){
  const canvas=document.createElement("canvas"),base=page.getViewport({scale:1});
  const viewport=page.getViewport({scale:2000/Math.max(base.width,base.height)});
  canvas.width=viewport.width;canvas.height=viewport.height;
  await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
  return canvas;
}
async function showPage(n,s=sample()){
  if(!s.pdf)return;
  const request=s.request=Symbol();
  try{
    n=Math.min(Math.max(1,Math.round(n)||1),s.pdf.numPages);
    const page=await s.pdf.getPage(n), content=await page.getTextContent();
    const canvas=await paintPage(page);
    if(request!==s.request)return;
    Object.assign(s,{page,content,canvas,number:n});
    if(sample()===s)refreshSheet();
  }catch(e){status("ページを開けません。"+e.message,true)}
}
function edit(){
  template().enabled=$("enabled").checked=true;
  changed();render();
}
function currentOffset(f){
  const s=sample();
  return s.page?reader.readBoxes(s.page,s.content,template()).offsets[f.id]:null;
}
function updateAnchor(bottom,reference){
  const f=field(),old=reference||currentOffset(f),text=$(bottom?"bottom-anchor":"anchor").value.trim();
  if(!bottom){
    if(!text){
      delete f.anchor;delete f.dx;delete f.dy;delete f.bottomAnchor;delete f.bottomGap;
    }else{
      const initial=!f.anchor;
      f.anchor=text;
      if(initial||reference){
        f.dx=0;f.dy=10;
        const point=currentOffset(f)?.origin;
        f.dx=point?Math.round((old?.x??f.x)-point.x):0;
        f.dy=point?Math.round((old?.y??f.y)-point.y):10;
      }
    }
  }else if(!text){
    delete f.bottomAnchor;delete f.bottomGap;
  }else{
    const initial=!f.bottomAnchor;
    f.bottomAnchor=text;
    if(initial||reference){
      f.bottomGap=-30;
      const point=currentOffset(f)?.end;
      f.bottomGap=point&&old?.h?Math.round(old.y+old.h-point.y):-30;
    }
  }
  edit();
}
function clamp(f,resize){
  if(resize){
    f.w=Math.min(1000-f.x,Math.max(5,f.w));
    f.h=Math.min(1000-f.y,Math.max(5,f.h));
  }
  f.x=Math.min(1000-f.w,Math.max(0,f.x));
  f.y=Math.min(1000-f.h,Math.max(0,f.y));
}
function add(source){
  const f=source?{...source,x:source.x+15,y:source.y+60}:{x:150,y:600,w:300,h:55};
  if(f.anchor){f.dx=Math.min(1000,f.dx+15);f.dy=Math.min(1000,f.dy+60)}
  f.id="extra_"+crypto.randomUUID().replaceAll("-","_");
  f.label=source?source.label+" のコピー":"追加項目";
  while(template().fields.some(a=>a.label===f.label))f.label+="＋";
  clamp(f);template().fields.push(f);selected=f.id;edit();
  $("label").select();
}
function position(box,f,offset){
  const {x,y,w,h}={...f,...offset};
  Object.assign(box.style,{left:x/10+"%",top:y/10+"%",width:w/10+"%",height:h/10+"%"});
}
function drag(e,f,box,offset){
  if(e.button!==0)return;
  e.preventDefault();
  const resize=e.target.tagName==="I", rect=$("paper").getBoundingClientRect(), initial={...f};
  selected=f.id;
  box.setPointerCapture(e.pointerId);
  box.classList.add("selected");
  box.onpointermove=m=>{
    const dx=Math.round((m.clientX-e.clientX)*1000/rect.width);
    const dy=Math.round((m.clientY-e.clientY)*1000/rect.height);
    if(f.anchor){
      const limit=n=>Math.max(-1000,Math.min(1000,n));
      if(resize){
        f.w=Math.min(1000,Math.max(5,initial.w+dx));
        if(offset.expanded) f.h=Math.min(1000,Math.max(5,Math.round(initial.h+dy/3)));
        else if(f.bottomAnchor) f.bottomGap=limit(initial.bottomGap+Math.max(5-offset.h,dy));
        else f.h=Math.min(1000,Math.max(5,initial.h+dy));
        clamp(f);
      }else{
        f.dx=limit(initial.dx+dx);f.dy=limit(initial.dy+dy);
        if(f.bottomAnchor)f.bottomGap=limit(initial.bottomGap+dy);
      }
      position(box,f,{x:offset.x+f.dx-initial.dx,y:offset.y+f.dy-initial.dy,
        h:offset.expanded?Math.min(3*f.h,1000-offset.y-f.dy+initial.dy):f.bottomAnchor?offset.h+f.bottomGap-initial.bottomGap-f.dy+initial.dy:f.h});
      return;
    }
    const a=resize?"w":"x",b=resize?"h":"y";
    f[a]=initial[a]+dx;f[b]=initial[b]+dy;clamp(f,resize);
    position(box,f,offset?{y:f.y+offset.y-initial.y,h:Math.max(5,f.h+offset.h-initial.h)}:null);
  };
  box.onlostpointercapture=()=>{
    if(["x","y","w","h","dx","dy","bottomGap"].some(k=>initial[k]!==f[k])) edit(); else render();
  };
}
function render(){
  const {page,content}=sample(), t=template();
  const {values,offsets}=page?reader.readBoxes(page,content,t):{values:{},offsets:{}};
  const project=page&&reader.readProject(page,content,area,t);
  $("boxes").replaceChildren();$("fields").replaceChildren();
  for(const f of t.fields){
    const info=offsets[f.id];
    const b=button($("fields"),f.label,()=>{selected=f.id;render()});
    if(f.id===selected)b.className="active";
    el("span",info?.error||values[f.id]||"—",b);
    if(f.anchor&&(!info||info.error))continue;
    const box=el("div","",$("boxes"));
    box.className=f.id===selected?"box selected":"box";
    position(box,f,offsets[f.id]);
    el("span",f.label,box);
    if(f.id===selected) el("i","",box);
    box.onpointerdown=e=>drag(e,f,box,offsets[f.id]);

  }
  $("remove").disabled=required(selected);
  if(document.activeElement!==$("label"))$("label").value=field().label;
  const f=field(),info=offsets[selected];
  if(document.activeElement!==$("anchor"))$("anchor").value=f.anchor||"";
  if(document.activeElement!==$("bottom-anchor"))$("bottom-anchor").value=f.bottomAnchor||"";
  $("bottom-row").hidden=!f.anchor;
  for(const k of ["x","y","dx","dy","w","h","bottomGap"]){
    const input=$("coord-"+k);
    input.parentElement.hidden=!(f.anchor?["dx","dy","w",f.bottomAnchor&&!info?.expanded?"bottomGap":"h"]:["x","y","w","h"]).includes(k);
    input.value=f[k]??"";
  }
  $("hint").classList.toggle("error",!!info?.error);
  $("hint").textContent=!f.anchor?"文字を指定すると、この枠は見出しの自動補正より文字からの距離を優先します。":
    info?.error||(info?.expanded?"下端の見出しが見つからないため、高さの3倍まで読み取ります。":!page?"テンプレートを選ぶと基準位置を確認できます。":
    "青い点が基準です。右・下がプラス、左・上がマイナスです。"+(f.bottomAnchor?"紫の点から下端までの距離も指定できます。":""));
  for(const [point,cls] of [[info?.origin,"origin"],[info?.end,"origin end"]]){
    if(!point)continue;
    const dot=el("div","",$("boxes"));dot.className=cls;
    dot.style.left=point.x/10+"%";dot.style.top=point.y/10+"%";
  }
  const role=defaults[area].fields.find(f=>f.id===selected)?.label||"追加項目";
  $("role").textContent="用途： "+role+" ／ 縦横各1000の相対単位";
  $("restore").replaceChildren(new Option("標準項目を戻す",""));
  for(const f of defaults[area].fields) if(!t.fields.some(a=>a.id===f.id))$("restore").add(new Option(f.label,f.id));
  $("restore").disabled=$("restore").length===1;
  $("result").textContent=!page?"テンプレートを選ぶと枠内の文字と登録候補が表示されます。":
    (t.enabled?"枠指定":"自動読み取り")+" ／ "+(!project?"このページは登録対象外です。":project.area!==area?"屋内・屋外の種類が違います。":
    [project.projectNumber,project.projectName,project.organization,project.location||project.tentNumber,project.controlRoom,project.approvedPower,project.powerDetails].filter(Boolean).join(" · "));
}
// Preview reads only the documents referenced by registered project pages.
let runId=0, proofId=0;
async function sources(kind){
  const records=JSON.parse(localStorage.getItem("festival-search-generated-projects-v1")||"[]");
  const byDoc=new Map();
  for(const project of records){
    if(project.area!==kind)continue;
    for(const ref of project.localReferences||[]){
      if(!ref.docId||ref.role&&ref.role!=="power")continue;
      if(!byDoc.has(ref.docId))byDoc.set(ref.docId,new Map());
      byDoc.get(ref.docId).set(Number(ref.pageStart||project.sourcePage),project);
    }
  }
  if(!byDoc.size)return [];
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open("festival-search-local",1);
    req.onupgradeneeded=()=>req.transaction.abort();
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try{
    const docs=db.transaction("documents","readonly").objectStore("documents");
    return await Promise.all(Array.from(byDoc,([id,expected])=>new Promise((resolve,reject)=>{
      const req=docs.get(id);
      req.onsuccess=()=>resolve({doc:req.result,expected});
      req.onerror=()=>reject(req.error);
    })));
  }finally{db.close()}
}
function filterRows(){
  for(const row of $("sheets").querySelectorAll("tbody tr"))
    row.hidden=$("only-missing").checked&&!row.querySelector(".missing");
}
async function inspectRegistered(){
  const token=++runId,kind=area,t=structuredClone(template());
  const name=kind==="indoor"?"屋内":"屋外";
  $("inspection-title").textContent="読み取りプレビュー ｜ "+name+" ・ "+(t.enabled?"枠指定":"自動読み取り");
  $("only-missing").checked=false;
  $("sheets").replaceChildren();
  $("summary").textContent="登録資料を確認中…";
  $("inspection").showModal();
  try{
    validate(draft);
    const files=await sources(kind);
    if(token!==runId)return;
    if(!files.length){
      $("summary").textContent="このブラウザーに"+name+"の企画情報がありません。検索画面の「資料の登録」で電力シートを登録してください。";
      return;
    }
    let total=0,missed=0,failed=0,changedCount=0;
    for(const [index,{doc,expected}] of files.entries()){
      if(token!==runId)return;
      $("summary").textContent=(index+1)+" / "+files.length+" ファイルを確認中…";
      el("h3",doc?[doc.region,doc.name].filter(Boolean).join(" ｜ "):"元資料なし",$("sheets"));
      try{
        if(doc?.type!=="電力シート"||doc.area!==name||!doc.blob)throw Error("登録元の電力シートが見つかりません。");
        const result=await reader.extractPowerSheet(doc.blob,kind,t);
        if(token!==runId)return;
        const found=new Map(result.projects.map(p=>[p.sourcePage,p]));
        const fields=(t.enabled?t:defaults[kind]).fields;
        const wrap=el("div","",$("sheets"));wrap.className="scroll-table";
        const table=el("table","",wrap),header=table.createTHead().insertRow(),body=table.createTBody();
        for(const title of ["原本","判定",...fields.map(f=>f.id==="place"?"実施場所":f.label)])el("th",title,header);
        const pages=[...new Set([...expected.keys(),...found.keys()])].sort((a,b)=>a-b);
        for(const page of pages){
          const p=found.get(page),old=expected.get(page),row=body.insertRow();
          button(row.insertCell(),"p."+page,()=>showProof(doc,page,t));
          const state=row.insertCell();
          if(!p){
            missed++;
            state.textContent="未検出";state.className="missing";
            const cell=row.insertCell();cell.colSpan=fields.length;
            cell.textContent="登録済み ｜ "+old.projectNumber+"　"+old.projectName;
            continue;
          }
          total++;
          const differs=old&&(old.projectNumber!==p.projectNumber||old.projectName!==p.projectName);
          if(differs)changedCount++;
          state.textContent=p.area!==kind?"種類違い":!old?"新規候補":differs?"番号・名前変更":"検出";
          if(differs)el("small","（登録済み "+old.projectNumber+" "+old.projectName+"）",state);
          for(const {id} of fields){
            const value=id==="place"?Sopo.placeText(p):id.startsWith("extra_")?p.extraFields?.[id]:p[id];
            const cell=row.insertCell();
            cell.textContent=value||"なし";
            if(!value)cell.className="missing";
          }
        }
        filterRows();
      }catch(e){
        if(token!==runId)return;
        failed++;el("p","確認できませんでした。"+e.message,$("sheets"));
      }
    }
    $("summary").textContent=files.length+"ファイル ｜ 検出 "+total+"件 ・ 未検出 "+missed+"件 ・ 番号や名前の変更 "+changedCount+"件 ・ 読み取り失敗 "+failed+"ファイル。ページ番号を押すと原本を確認できます。";
  }catch(e){if(token===runId)$("summary").textContent="プレビューできません。"+e.message}
}
async function showProof(doc,n,t){
  const id=++proofId;
  $("original-title").textContent=doc.name+" ｜ p."+n;
  $("proof").textContent="原本を開いています…";
  $("original").showModal();
  let pdf;
  try{
    pdf=await openPdf(doc.blob);
    const page=await pdf.getPage(n),content=await page.getTextContent();
    const canvas=await paintPage(page);
    if(id!==proofId)return;
    $("proof").replaceChildren(canvas);
    if(t.enabled){
      const {offsets}=reader.readBoxes(page,content,t);
      for(const f of t.fields){
        if(offsets[f.id]?.error)continue;
        const box=el("div","",$("proof"));box.className="box";
        position(box,f,offsets[f.id]);el("span",f.label,box);
      }
    }
  }catch(e){if(id===proofId)$("proof").textContent=e.message}
  finally{await pdf?.destroy()}
}
async function test(){
  const s=sample(),t=structuredClone(template()),kind=area;
  if(!s.file)return;
  $("test").disabled=true;
  $("report").textContent="読み取り中…";
  try{
    validate(draft);
    const result=await reader.extractPowerSheet(s.file,area,t);
    if(s!==sample()||JSON.stringify(t)!==JSON.stringify(template()))return;
    $("report").replaceChildren();
    const mismatch=result.projects.some(p=>p.area!==kind);
    el("strong",result.pageCount+"ページ中 "+result.projects.length+"件"+(mismatch?" ／ 屋内・屋外を確認してください":""),$("report"));
    for(const p of result.projects) button($("report"),"p."+p.sourcePage+"　"+p.projectNumber+" "+p.projectName+"　"+p.approvedPower,()=>showPage(p.sourcePage));
  }catch(e){status(e.message,true);$("report").replaceChildren()}
  finally{$("test").disabled=!sample().page}
}
function rules(){
  $("rules").replaceChildren();
  for(const [k,title] of [["indoor","屋内"],["outdoor","屋外"]]){
    const row=el("div","",$("rules"));row.className="bar";
    const input=el("input","",el("label",title+"　",row));
    input.type="number";input.min=0;input.step="any";input.value=draft[k+"Watts"];
    el("span","W",row);
    const select=el("select","",row);
    select.add(new Option("を超える","gt"));select.add(new Option("以上","gte"));
    select.value=draft[k+"Inclusive"]?"gte":"gt";
    input.oninput=()=>{draft[k+"Watts"]=input.valueAsNumber;changed()};
    select.onchange=()=>{draft[k+"Inclusive"]=select.value==="gte";changed()};
  }
}
function guideForm(){
  const form=$("form"),g=draft.guide;
  form.replaceChildren();
  function input(obj,k,title,multi=true){
    const input=el(multi?"textarea":"input","",el("label",title,form));
    input.value=obj[k]??"";
    input.oninput=()=>{obj[k]=input.value;changed();preview()};
  }
  function rebuild(){changed();guideForm()}
  input(g,"title","ページ名",false);input(g,"intro","概要");input(g,"heading","紹介の見出し",false);input(g,"about","紹介文");
  input(g,"notice","自由記入欄（紹介文とSTEP 1の間に別枠で表示・空欄なら非表示）");
  g.steps.forEach((step,i)=>{
    el("h3","STEP "+(i+1),form);
    if(i){
      const row=el("div","",form);row.className="bar";
      for(const [d,label] of [[-1,"↑"],[1,"↓"]])button(row,label,()=>{
        g.steps.splice(i+d,0,...g.steps.splice(i,1));rebuild();
      }).disabled=i+d<1||i+d>=g.steps.length;
      button(row,"削除",()=>{if(confirm("このステップを削除しますか？")){g.steps.splice(i,1);rebuild()}});
    }
    input(step,"title","見出し",false);input(step,"body","説明");input(step,"list","箇条書き（1行ずつ）");input(step,"note","補足");
    if(!i)for(const tip of g.tips){input(tip,"title","端末名",false);input(tip,"body","案内文")}
  });
  button(form,"＋ ステップを追加",()=>{g.steps.push({title:"新しい手順",body:"",list:"",note:""});rebuild()});
  preview();
}
function preview(){
  const p=$("preview"),g=draft.guide;
  p.replaceChildren();el("small","文章プレビュー",p);
  el("h2",g.title,p);el("p",g.intro,p);el("h3",g.heading,p);el("p",g.about,p);
  if(g.notice?.trim())el("p",g.notice,p).style.cssText="white-space:pre-line;border:1px solid #bdcfda;border-radius:10px;padding:12px;overflow-wrap:anywhere";
  g.steps.forEach((step,i)=>{
    el("h3","STEP "+(i+1)+"　"+step.title,p);
    el("p",step.body,p);
    for(const line of step.list.split("\n").filter(Boolean))el("p","・"+line,p);
    if(step.note)el("p",step.note,p);
    if(!i)for(const tip of g.tips){el("strong",tip.title,p);el("p",tip.body,p)}
  });
}
if(Sopo.desktop())start();
matchMedia("(any-hover: hover) and (any-pointer: fine)").addEventListener("change",()=>{
  if(!Sopo.desktop())location.replace("index.html");
});
