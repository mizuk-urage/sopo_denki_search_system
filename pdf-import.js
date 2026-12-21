/* Offline PDF text reader. Vendored PDF.js is licensed under Apache-2.0. */
import * as pdfjs from "./vendor/pdfjs/pdf.min.js";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.js", import.meta.url).href;

function linesOf(items) {
  const rows = [];
  for (const item of items) {
    const value = String(item.str || "").trim();
    if (!value) continue;
    const x = item.transform?.[4] || 0;
    const y = item.transform?.[5] || 0;
    let row = rows.find(candidate => Math.abs(candidate.y - y) <= 2.5);
    if (!row) rows.push(row = { y, items: [] });
    row.items.push({ x, width: item.width || 0, value });
  }
  return rows.map(row => {
    row.items.sort((a, b) => a.x - b.x);
    let text = "", end = null;
    for (const item of row.items) {
      if (end !== null && item.x - end > 2.5) text += " ";
      text += item.value;
      end = item.x + item.width;
    }
    return { y: row.y, items: row.items, text: text.trim() };
  }).sort((a, b) => b.y - a.y);
}

function clean(value) { return String(value || "").replace(/\s+/g, " ").replace(/^[\s:：]+|[\s:：]+$/g, "").trim(); }

// The power sheet is a two-column table.  Prefer the actual "使用系統"
// heading as its divider, rather than assuming every edition uses the same x
// coordinate.  The 250 fallback keeps older sheets (without that heading)
// readable as before.
function splitPowerColumns(rows, powerLabel) {
  if (!powerLabel) return { approvedPower: "", powerDetails: "" };
  const powerLabelY = labelY(rows, powerLabel);
  const powerRow = rows.filter(row => row.y < powerLabelY - 8 && row.y > powerLabelY - 75).sort((a, b) => b.y - a.y)[0];
  if (!powerRow) return { approvedPower: "", powerDetails: "" };
  const nearbyRows = rows.filter(row => Math.abs(row.y - powerLabelY) <= 18);
  const systemLabel = nearbyRows.flatMap(row => row.items).find(item => /使用\s*系統/.test(item.value));
  const divider = systemLabel?.x || 250;
  const values = powerRow.items.filter(item => !/(使用許可電力|使用\s*系統)/.test(item.value));
  return {
    approvedPower: clean(values.filter(item => item.x < divider).map(item => item.value).join(" ")),
    powerDetails: clean(values.filter(item => item.x >= divider).map(item => item.value).join(" "))
  };
}

function parseProjectPage(pageNumber, rows, fullText) {
  const numberLabel = rows.flatMap(row => row.items).find(item => item.value.includes("企画番号") || item.value === "番号");
  const nameLabel = rows.flatMap(row => row.items).find(item => item.value === "企画名");
  const groupLabelRow = rows.find(row => row.y > (nameLabel ? 500 : 0) && row.items.some(item => item.value === "団体名"));
  const groupLabel = groupLabelRow?.items.find(item => item.value === "団体名");
  if (!numberLabel || !nameLabel || !groupLabel) return null;
  const locationLabel = rows.flatMap(row => row.items).find(item => item.value.includes("企画実施場所"));
  const lowerBoundary = locationLabel ? labelY(rows, locationLabel) : numberLabelY(rows, numberLabel) - 120;
  const valueRows = rows.filter(row => row.y < numberLabelY(rows, numberLabel) - 8 && row.y > lowerBoundary + 8);
  const nameX = nameLabel.x, groupX = groupLabel.x;
  const column = (minX, maxX) => valueRows.map(row => row.items.filter(item => item.x >= minX && item.x < maxX).map(item => item.value).join(" ").trim()).filter(Boolean).join(" ");
  const projectNumber = clean(column(0, nameX));
  const projectName = clean(column(nameX, groupX));
  const organization = clean(column(groupX, 900));
  if (!projectNumber || !projectName) return null;

  const placeRow = locationLabel && rows.filter(row => row.y < locationLabelY(rows, locationLabel) - 8 && row.y > locationLabelY(rows, locationLabel) - 75).sort((a,b) => b.y-a.y)[0];
  const placeText = placeRow?.items.filter(item => item.x < 280).map(item => item.value).join(" ").trim() || "";
  const controlRoom = clean(placeRow?.items.filter(item => item.x >= 280).map(item => item.value).join(" ").trim() || "");
  const powerLabel = rows.flatMap(row => row.items).find(item => item.value.includes("使用許可電力"));
  const { approvedPower: powerText, powerDetails } = splitPowerColumns(rows, powerLabel);
  const isOutdoor = fullText.includes("屋外企画用");
  const area = isOutdoor ? "outdoor" : "indoor";
  return {
    id: `power-import-${pageNumber}`,
    projectNumber,
    projectName,
    organization,
    area,
    location: isOutdoor ? "" : placeText,
    tentNumber: isOutdoor ? placeText : "",
    controlRoom: /^(なし|無|-)$/u.test(controlRoom) ? "" : controlRoom,
    approvedPower: clean(powerText || (/0\s*W\s*と申請/.test(fullText) ? "0W" : "")),
    powerDetails,
    keywords: [],
    otherText: "",
    searchText: clean(fullText),
    references: [],
    sourcePage: pageNumber
  };
}

function labelY(rows, target) {
  for (const row of rows) if (row.items.includes(target)) return row.y;
  return 0;
}
const numberLabelY = labelY;
const locationLabelY = labelY;

// Coordinates are thousandths of the displayed page, independent of zoom.
// Use the start of the matched text on its PDF baseline as the origin.
function findHeading(items,text){
  const normalize=s=>s.normalize("NFKC").replace(/\s/g,"");
  const needle=normalize(text);
  if(!needle)return null;
  const lines=[];
  for(const item of items){
    let line=lines.find(l=>Math.abs(l.y-item.baseline)<3);
    if(!line)lines.push(line={y:item.baseline,items:[]});
    line.items.push(item);
  }
  for(const line of lines.sort((a,b)=>a.y-b.y)){
    const parts=line.items.sort((a,b)=>a.left-b.left);
    const strings=parts.map(i=>normalize(i.str));
    let start=strings.join("").indexOf(needle);
    if(start<0)continue;
    for(const [i,s] of strings.entries()){
      if(start<s.length){
        const part=parts[i];
        return {x:Math.round(part.left+part.span*start/s.length),y:Math.round(part.baseline)};
      }
      start-=s.length;
    }
  }
  return null;
}

function readBoxes(page,content,template) {
  const v=page.getViewport({scale:1});
  const items=content.items.filter(i=>i.str?.trim()).map(i=>{
    const [a,b,c,d,e,f]=pdfjs.Util.transform(v.transform,i.transform);
    const width=i.width*v.scale;
    const angle=Math.atan2(b,a);
    return {...i, transform:[a,b,c,d,e,-f],width,
      x:1000*(e+Math.cos(angle)*width/2+c*.35)/v.width,
      y:1000*(f+Math.sin(angle)*width/2+d*.35)/v.height,
      left:1000*e/v.width,span:1000*width/v.width,baseline:1000*f/v.height};
  });
  const anchor=label=>items.find(i=>i.str.replace(/\s/g,"").includes(label))?.baseline;
  const place=anchor("企画実施場所"), power=anchor("使用許可電力");
  const values={}, offsets={}, matches=new Map();
  const locate=text=>{
    if(!matches.has(text))matches.set(text,findHeading(items,text));
    return matches.get(text);
  };
  for(const f of template.fields){
    let dy=0, bottom=f.y+f.h, x=f.x, origin=null, end=null;
    if(f.anchor){
      origin=locate(f.anchor);
      // Some sheets abbreviate the number heading. Avoid matching 系統番号.
      if(!origin&&f.id==="projectNumber"&&f.anchor==="企画番号"){
        const short=items.find(i=>i.str.trim()==="番号");
        if(short)origin={x:Math.round(short.left),y:Math.round(short.baseline)};
      }
      const locationRow=f.id==="place"||f.id==="controlRoom";
      const lower=f.bottomAnchor||(locationRow?"使用許可電力":null);
      if(lower)end=locate(lower);
      if(origin){
        x=origin.x+f.dx;
        dy=origin.y+f.dy-f.y;
        if(end)bottom=end.y+(f.bottomGap??-23)-dy;
        else if(locationRow)bottom=Math.min(f.y+3*f.h,1000-dy);
      }
      const missing=!origin?f.anchor:f.bottomAnchor&&!end&&!locationRow?f.bottomAnchor:null;
      if(missing||bottom<=f.y||x+f.w<=0||x>=1000||f.y+dy>=1000||bottom+dy<=0){
        offsets[f.id]={origin,end,error:missing?"基準未検出「"+missing+"」":"枠の位置・高さを確認してください"};
        values[f.id]="";
        continue;
      }
    }else if(template.follow){
      if(["place","controlRoom"].includes(f.id)&&place!=null) dy=Math.round(place-352);
      if(["approvedPower","powerDetails"].includes(f.id)&&power!=null) dy=Math.round(power-448);
      if(["projectNumber","projectName","organization"].includes(f.id)&&place!=null) bottom+=Math.round(place-352);
    }
    bottom=f.anchor?bottom+dy:Math.max(f.y+dy+5,Math.min(1000,bottom+dy));
    const y=f.y+dy;
    offsets[f.id]={x,y,h:bottom-y,origin,end,expanded:!!origin&&!end&&["place","controlRoom"].includes(f.id)};
    const selected=items.filter(i=>i.x>=x&&i.x<x+f.w&&i.y>=y&&i.y<bottom);
    values[f.id]=linesOf(selected).map(row=>row.text).join(" ").trim();
  }
  return {values,offsets};
}

function readProject(page,content,area,template){
  const rows=linesOf(content.items), fullText=rows.map(r=>r.text).join(" ");
  if(!template?.enabled){
    return parseProjectPage(page.pageNumber,rows,fullText);
  }
  const compact=fullText.replace(/\s/g,"");
  if(!compact.includes(template.marker.replace(/\s/g,""))) return null;
  const {values}=readBoxes(page,content,template);
  if(!values.projectName||!values.projectNumber) return null;
  const detected=compact.includes("屋外企画用")?"outdoor":compact.includes("屋内企画用")?"indoor":area;
  return {
    id:"power-import-"+page.pageNumber,sourcePage:page.pageNumber,area:detected,
    projectNumber:values.projectNumber,projectName:values.projectName,organization:values.organization||"",
    location:area==="indoor"?values.place||"":"",tentNumber:area==="outdoor"?values.place||"":"",
    controlRoom:/^(なし|無|-)$/.test(values.controlRoom)?"":values.controlRoom||"",
    approvedPower:values.approvedPower||(template.fields.some(f=>f.id==="approvedPower"&&f.anchor==="使用許可電力")&&!compact.includes("使用許可電力")&&/(?:^|[^\d])0\s*W\s*と申請/.test(fullText)?"0W":""),powerDetails:values.powerDetails||"",
    extraFields:Object.fromEntries(Object.entries(values).filter(([id])=>id.startsWith("extra_"))),
    fieldLabels:Object.fromEntries(template.fields.map(f=>[f.id,f.label])),
    references:[],keywords:[],otherText:"",searchText:fullText
  };
}

async function extractPowerSheet(file,area,template=globalThis.sopoAdminSettings?.[area]) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({
    data: bytes,
    cMapUrl: new URL("./vendor/pdfjs/cmaps/", import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("./vendor/pdfjs/standard_fonts/", import.meta.url).href,
    useWorkerFetch: false
  }).promise;
  const pages = [], allPageText = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const rows = linesOf(content.items);
    const fullText = rows.map(row => row.text).join(" ");
    allPageText[pageNumber] = fullText;
    const project = readProject(page,content,area,template);
    if (project) pages.push({ project, fullText });
  }
  pages.forEach((entry, index) => {
    const lastPage = (pages[index + 1]?.project.sourcePage || (pdf.numPages + 1)) - 1;
    entry.project.localReferences = [{ pageStart: entry.project.sourcePage, pageEnd: lastPage, label: "電力シート", role: "power" }];
    entry.project.searchText = allPageText.slice(entry.project.sourcePage, lastPage + 1).join(" ").trim();
  });
  const result={ pageCount: pdf.numPages, projects: pages.map(entry => entry.project) };
  await pdf.destroy();
  return result;
}

async function inspectPdf(file) {
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL("./vendor/pdfjs/cmaps/", import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("./vendor/pdfjs/standard_fonts/", import.meta.url).href,
    useWorkerFetch: false
  }).promise;
  const pages=[];
  for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){
    const page=await pdf.getPage(pageNumber);
    const content=await page.getTextContent();
    pages.push(content.items.map(item=>item.str||"").filter(Boolean).join(" ").replace(/\s+/g," ").trim());
  }
  const result={ pageCount: pdf.numPages, pages, text: pages.join(" ").trim() };
  await pdf.destroy();
  return result;
}

async function renderPdfPages(source, pageNumbers, container, options = {}) {
  await container.__pdfCleanup?.();
  const pdf = await pdfjs.getDocument({
    url: new URL(source, location.href).href,
    cMapUrl: new URL("./vendor/pdfjs/cmaps/", import.meta.url).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("./vendor/pdfjs/standard_fonts/", import.meta.url).href,
    useWorkerFetch: false
  }).promise;
  let pageNumbersToShow=options.allPages?Array.from({length:pdf.numPages},(_,index)=>index+1):pageNumbers;
  pageNumbersToShow=[...new Set(pageNumbersToShow)].filter(number=>Number.isInteger(number)&&number>=1&&number<=pdf.numPages);
  const hits=new Set(options.hitPages||[]),viewerId=options.viewerId||`pdf-${Date.now()}`;
  const pageNodes=[];
  // placeholderのアスペクト比はPDFのネイティブ比率（scale=1）を使う。
  // container.clientWidthが0になるタイミング（DOM挿入直後など）でも正しい縦横比を保つ。
  for(const pageNumber of pageNumbersToShow){
    const page=await pdf.getPage(pageNumber);
    const base=page.getViewport({scale:1});
    const nativeRatio=`${base.width} / ${base.height}`;
    const wrapper=document.createElement("section");
    wrapper.className=`pdf-page-item${hits.has(pageNumber)?" is-hit":""}`;
    wrapper.id=`${viewerId}-page-${pageNumber}`;
    wrapper.dataset.page=String(pageNumber);
    wrapper.dataset.nativeWidth=String(base.width);
    wrapper.dataset.nativeHeight=String(base.height);
    const label=document.createElement("p");label.className="pdf-page-label";
    label.textContent=hits.has(pageNumber)?`${pageNumber}ページ · 企画名ヒット`:`${pageNumber}ページ`;
    const placeholder=document.createElement("div");placeholder.className="pdf-page-placeholder";
    placeholder.style.aspectRatio=nativeRatio;
    placeholder.style.width="100%";
    placeholder.textContent="ページを表示します";
    wrapper.append(label,placeholder);container.append(wrapper);pageNodes.push(wrapper);
  }
  const firstHitPage=options.hitPages?.[0];
  const initialNode=firstHitPage?pageNodes.find(node=>Number(node.dataset.page)===firstHitPage):null;
  if(initialNode){
    container.scrollLeft=initialNode.offsetLeft;
    requestAnimationFrame(()=>{if(!disposed&&initialNode.isConnected)container.scrollLeft=initialNode.offsetLeft;});
  }
  let disposed=false;
  const tasks=new Map();
  const renderPage=async wrapper=>{
    if(disposed||wrapper.dataset.rendered==="true"||tasks.has(wrapper))return;
    const page=await pdf.getPage(Number(wrapper.dataset.page));
    if(disposed||wrapper.dataset.visible!=="true")return;
    const containerWidth=container.clientWidth||container.offsetWidth||container.parentElement?.clientWidth||600;
    const wrapperWidth=wrapper.clientWidth>0?(wrapper.clientWidth-20):(containerWidth-22);
    const targetWidth=Math.max(180,wrapperWidth);
    const nativeWidth=Number(wrapper.dataset.nativeWidth)||600;
    const nativeHeight=Number(wrapper.dataset.nativeHeight)||800;
    const dpr=Math.min(window.devicePixelRatio||1,4);
    const scale=(targetWidth/nativeWidth)*dpr;
    const viewport=page.getViewport({scale});
    const canvas=document.createElement("canvas");
    canvas.className="pdf-page-canvas";
    canvas.width=Math.floor(viewport.width);
    canvas.height=Math.floor(viewport.height);
    canvas.style.aspectRatio=`${nativeWidth} / ${nativeHeight}`;
    canvas.style.width="100%";
    canvas.style.height="auto";
    const task=page.render({canvasContext:canvas.getContext("2d"),viewport});
    tasks.set(wrapper,task);
    try{
      await task.promise;
      if(!disposed&&wrapper.isConnected&&wrapper.dataset.visible==="true"){
        wrapper.querySelector(".pdf-page-placeholder")?.remove();
        wrapper.append(canvas);
        wrapper.dataset.rendered="true";
      }else{canvas.width=0;canvas.height=0;}
    }catch(error){
      if(error?.name!=="RenderingCancelledException")throw error;
      if(!disposed&&wrapper.dataset.visible==="true")queueMicrotask(()=>renderPage(wrapper).catch(console.warn));
    }finally{tasks.delete(wrapper);}
  };
  const releasePage=wrapper=>{
    tasks.get(wrapper)?.cancel();
    if(wrapper.dataset.rendered==="true"){
      const canvas=wrapper.querySelector("canvas");if(canvas){canvas.width=0;canvas.height=0;canvas.remove();}
      wrapper.dataset.rendered="false";
      const placeholder=document.createElement("div");placeholder.className="pdf-page-placeholder";
      placeholder.style.aspectRatio=`${wrapper.dataset.nativeWidth} / ${wrapper.dataset.nativeHeight}`;
      placeholder.style.width="100%";
      placeholder.textContent="ページを表示します";wrapper.append(placeholder);
    }
  };
  let observer;
  if("IntersectionObserver" in window){
    observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
      const wrapper=entry.target;wrapper.dataset.visible=String(entry.isIntersecting);
      if(entry.isIntersecting)renderPage(wrapper).catch(error=>{wrapper.querySelector(".pdf-page-placeholder")?.replaceChildren(document.createTextNode("このページを表示できませんでした"));console.warn(error);});
      else releasePage(wrapper);
    }),{root:null,rootMargin:"0px 900px"});
    pageNodes.forEach(node=>observer.observe(node));
  }else{
    for(const node of pageNodes){node.dataset.visible="true";await renderPage(node);}
  }
  const cleanup=async()=>{disposed=true;observer?.disconnect();tasks.forEach(task=>task.cancel());container.querySelectorAll("canvas").forEach(canvas=>{canvas.width=0;canvas.height=0;});await pdf.destroy();};
  container.__pdfCleanup=cleanup;
  return cleanup;
}

window.FestivalPdfImportReady = Promise.resolve({ readBoxes, readProject, extractPowerSheet, inspectPdf, renderPdfPages, splitPowerColumns });
