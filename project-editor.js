// Only explicit edits are included in settings. The underlying PDF records stay local.
export function makeEditor({draft,changed,el,button,sources,showProof,status}){
  const {config,identity,effective,relevant}=ProjectTools;
  const root=document.getElementById("projects"),prefs=document.getElementById("filter-settings");
  const c=()=>draft().projects??=config(draft());
  let area="outdoor",column="projectName",query="",region="",missing=false,match="",value="";
  let rows=[],selected=new Set(),undo=[],last=null,epoch=0;
  function select(parent,label,pairs,current,change){
    const wrap=el("label",label+" ",parent),s=el("select","",wrap);
    for(const [id,name] of pairs)s.add(new Option(name,id));
    s.value=current;
    s.onchange=()=>change(s.value);return s;
  }
  function input(parent,label,v,onchange,type="text"){
    const wrap=el("label",label+" ",parent),i=el("input","",wrap);
    i.type=type;i.value=v;i.onchange=()=>onchange(i.value.trim());return i;
  }
  function check(parent,label,on,fn){
    const wrap=el("label","",parent),b=el("input","",wrap);
    b.type="checkbox";b.checked=on;b.onchange=()=>fn(b.checked);
    wrap.append(" "+label);return b;
  }
  function bar(parent){const e=el("div","",parent);e.className="bar";return e}
  const uid=()=>crypto.randomUUID();
  function snapshot(){
    undo.push(structuredClone({changes:c().changes,attributes:c().attributes}));
    if(undo.length>20)undo.shift();
    changed();
    const undoButton=root.querySelector(".undo-edit");if(undoButton)undoButton.disabled=false;
  }
  function resetSelection(){selected.clear();last=null;match="";value="";missing=false}
  function editPrefs(){
    prefs.replaceChildren();
    const cfg=c();
    el("h2","個人フラグ",prefs);
    el("p","名称は全員共通です。旗のオン・オフはこの端末だけに保存します。",prefs);
    const names=bar(prefs);
    cfg.flags.forEach((name,i)=>{
      const x=input(names,"⚑ "+(i+1),name,v=>{cfg.flags[i]=v;changed()});
      x.maxLength=24;x.parentElement.className="flag-name f"+i;
    });
    el("h3","絞り込みに使う項目",prefs);
    const box=bar(prefs);
    for(const [k,label] of Object.entries({indoor:"屋内使用系統を自動判定",rooms:"控室の系統を含める",region:"エリア",power:"通常電力・0W・未検出",room:"控室の有無"}))
      check(box,label,cfg[k],v=>{cfg[k]=v;changed()});
    el("p","追加項目の設定は「企画情報」で編集できます。",prefs);
  }
  async function open(){
    const id=++epoch;root.textContent="登録済みの資料を確認しています…";
    try{
      const docs=await sources(area);
      if(id!==epoch)return;
      rows=[];
      const seen=new Set();
      docs.sort((a,b)=>Number(a.doc?.region==="全体")-Number(b.doc?.region==="全体"));
      for(const {doc,expected} of docs){
        if(!doc)continue;
        for(const [page,p] of [...expected].sort(([a],[b])=>a-b)){
          const key=JSON.stringify([ProjectTools.matchKey(p),ProjectTools.nameKey(p.projectName)]);
          if(seen.has(key))continue;
          seen.add(key);rows.push({doc,page,p,key});
        }
      }
      resetSelection();draw();
    }catch(e){root.textContent="資料を開けませんでした。"+e.message}
  }
  function columns(){
    const list=[["projectName","企画名"],["organization","団体名"],[area==="indoor"?"location":"tentNumber",area==="indoor"?"実施場所":"テント番号"],
    ["controlRoom","控室"],["approvedPower","許可電力"],["powerDetails",area==="indoor"?"使用系統":"電ドラ情報"],["region","資料エリア"],["otherText","補足"]];
    const fields=new Map(list);
    for(const r of rows)for(const [id,name] of Object.entries(r.p.fieldLabels||{}))
      if(id.startsWith("extra_"))fields.set(id,name);
    const t=draft()[area];
    if(t.enabled)for(const f of t.fields)if(f.id!=="projectNumber")fields.set(f.id==="place"?(area==="indoor"?"location":"tentNumber"):f.id,f.label);
    return [...fields,...c().attributes.filter(a=>relevant(a,area)).map(a=>[a.id,a.name])];
  }
  const folded=new Set();
  function fold(parent,key,label){
    const section=el("details","",parent);
    section.open=!folded.has(key);
    el("summary",label,section);
    section.ontoggle=()=>{
      if(!section.isConnected)return;
      if(section.open)folded.delete(key);else folded.add(key);
    };
    return section;
  }
  const outdoorItem=a=>a.id==="outdoorCircuit"||a.name==="屋外使用系統";
  const groupName=o=>{
    const cut=o.name.lastIndexOf("-");
    return cut>0?o.name.slice(0,cut):ProjectTools.areas[/^area_(\d+)_/.exec(o.id)?.[1]]||"その他";
  };
  const destinations=new Map();
  function optionContainers(parent,a,mode){
    const groups=new Map();
    if(!outdoorItem(a))return ()=>parent;
    return o=>{
      const area=groupName(o);
      if(!groups.has(area)){
        const section=fold(parent,JSON.stringify([mode,a.id,area]),area);
        section.className="option-area";
        const content=el("div","",section);content.className="area-options";
        groups.set(area,content);
      }
      return groups.get(area);
    };
  }
  function attrPanel(parent){
    const panel=el("div","",parent);
    const create=el("section","",panel);create.className="create-item";
    el("h3","新しい項目を追加",create);
    const current=el("section","",panel);current.className="existing-items";
    el("h3","登録済みの項目を編集",current);
    el("p","項目名を押すと開閉できます。選択肢は各項目の中で追加・変更できます。",current);
    const list=el("div","",current);
    if(!c().attributes.some(a=>relevant(a,area)))el("p","追加項目はありません。",list);
    function removeField(id,option){
      for(const [key,row] of Object.entries(c().changes)){
        if(option&&row[id])row[id]=row[id].filter(x=>x!==option);
        if(!option||!row[id]?.length)delete row[id];
        ProjectTools.cleanup(c(),key);
      }
    }
    function refreshPanel(){
      draw();
    }
    panel.className="attribute-editor";
    function remove(text,fn){
      if(!confirm(text+"を削除しますか？割り当て済みの値も解除されます。"))return;
      snapshot();fn();resetSelection();refreshPanel();
    }
    for(const a of c().attributes){
      if(!relevant(a,area))continue;
      const group=fold(list,a.id,a.name);group.className="item-group";
      group.dataset.item=a.id;
      const line=bar(group);
      const title=input(line,"項目名",a.name,v=>{
        if(!v||c().attributes.some(x=>x!==a&&x.name===v)){title.value=a.name;return status("項目名を確認してください。",true)}
        snapshot();a.name=v;group.querySelector("summary").textContent=v;
        for(const t of root.querySelectorAll("[data-tab-item]"))if(t.dataset.tabItem===a.id)t.textContent=v;
        for(const opt of root.querySelectorAll("option"))if(opt.value===a.id)opt.textContent=v;
      });
      title.maxLength=80;
      el("strong",a.type==="multi"?"複数選択":"自由記述",line);
      el("small",({both:"共通",indoor:"屋内",outdoor:"屋外"})[a.area],line);
      button(line,"項目を削除",()=>remove(a.name,()=>{
        c().attributes=c().attributes.filter(x=>x!==a);removeField(a.id);
      }));
      if(a.type==="multi"){
        const addRow=bar(group);addRow.classList.add("option-create");
        let destination,newArea;
        if(outdoorItem(a)){
          const names=[...new Set(a.options.map(groupName))];
          const pairs=names.map((name,i)=>[String(i),name]);
          const previous=names.indexOf(destinations.get(a.id));
          destination=select(addRow,"追加先エリア",[["","指定なし"],...pairs,["__new","＋ 新しいエリア"]],previous<0?"":String(previous),v=>{
            newArea.parentElement.hidden=v!=="__new";
            if(v==="__new")newArea.focus();
          });
          newArea=input(addRow,"新しいエリア名","",()=>{});
          newArea.size=10;newArea.maxLength=60;newArea.parentElement.hidden=true;
        }
        if(destination)el("p","エリアを選んで「A」と入力すると、エリア名に「-A」が付きます。",group);
        const opts=bar(group);
        const container=optionContainers(opts,a,"edit");
        a.options.forEach((o,i)=>{
          const unit=el("span","",container(o));
          const edit=input(unit,"",o.name,v=>{
            if(!v||v==="未設定"||a.options.some(x=>x!==o&&x.name===v)){edit.value=o.name;return status("選択肢名を確認してください。",true)}
            snapshot();o.name=v;
            const active=root.querySelector(".choice-palette");
            if(active&&column===a.id)active.dispatchEvent(new Event("rename"));
            for(const opt of root.querySelectorAll("option"))if(opt.value===o.id)opt.textContent=v;
          });
          edit.size=12;edit.maxLength=80;edit.setAttribute("aria-label","選択肢 "+(i+1));
          button(unit,"←",()=>{snapshot();a.options.splice(i-1,0,...a.options.splice(i,1));refreshPanel()}).disabled=!i;
          button(unit,"×",()=>remove(o.name,()=>{a.options.splice(i,1);removeField(a.id,o.id)}));
        });
        const add=input(addRow,"新しい選択肢","",()=>{});add.size=13;add.maxLength=80;add.className="new-option";
        const submit=()=>{
          const raw=add.value.trim();
          const prefix=destination?.value==="__new"?newArea.value.trim():destination?.value?destination.selectedOptions[0].text:"";
          if(destination?.value==="__new"&&(!prefix||a.options.some(o=>groupName(o)===prefix)))return status("新しいエリア名を確認してください。既存のエリアは一覧から選べます。",true);
          if(!raw||prefix&&raw.includes("-")&&!raw.startsWith(prefix+"-"))return status("選択肢名にはエリア名に続く文字を入力してください。",true);
          const name=prefix&&!raw.startsWith(prefix+"-")?prefix+"-"+raw:raw;
          if(name.length>80||prefix&&(!name.slice(prefix.length+1)||name.slice(prefix.length+1).includes("-")))return status("選択肢名はエリア名を含めて80文字以内で、末尾にはハイフンを使わず入力してください。",true);
          if(!name||name==="未設定"||a.options.some(o=>o.name===name))return status("選択肢は空欄や重複を避けてください。",true);
          snapshot();const id=uid();a.options.push({id,name});
          if(destination){
            destinations.set(a.id,prefix);
            for(const mode of ["edit","assign"])folded.delete(JSON.stringify([mode,a.id,groupName({id,name})]));
          }
          matrix=true;column=a.id;resetSelection();picked.set(a.id,id);
          refreshPanel();
          Array.from(root.querySelectorAll(".item-group")).find(g=>g.dataset.item===a.id)?.querySelector(".new-option")?.focus();
        };
        button(addRow,"＋ 選択肢",submit);add.onkeydown=e=>{if(e.key==="Enter"&&!e.isComposing)submit()};
      }
    }
    const row=bar(create);
    const name=input(row,"追加する項目名","",()=>{});
    const hints={
      multi:"複数選択：当てはまるものをいくつでも選べます。",
      text:"自由記述：文字や文章を入力します。記入内容はキーワード検索できます。",
    };
    const type=select(row,"入力形式",[["multi","複数選択"],["text","自由記述"]],"multi",v=>{hint.textContent=hints[v]});
    const hint=el("p",hints[type.value],create);name.maxLength=80;
    const scope=select(row,"対象",[[area,area==="indoor"?"屋内":"屋外"],["both","共通"]],area,()=>{});
    button(row,"＋ 項目を追加",()=>{
      if(!name.value.trim()||c().attributes.some(a=>a.name===name.value.trim()))return status("項目名を確認してください。",true);
      snapshot();matrix=true;column="attr_"+uid();resetSelection();
      c().attributes.push({id:column,name:name.value.trim(),type:type.value,area:scope.value,filter:type.value==="multi",show:true,options:[]});refreshPanel();
      const added=root.querySelector('.item-group[data-item="'+column+'"]');
      added?.scrollIntoView({block:"center"});
      added?.querySelector(".new-option")?.focus({preventScroll:true});
    });
  }
  const picked=new Map();
  function assignmentGrid(card,a,undoButton){
    const kind="選択肢";
    const dock=root.querySelector(".assignment-dock");
    el("p","① 選択肢を選ぶ　② 企画のマスを押して割り当てる。もう一度押すと解除。ほかの割り当ては残る。「この端末に適用」で保存します。",dock);
    const palette=bar(dock);palette.classList.add("choice-palette");
    palette.setAttribute("role","group");palette.setAttribute("aria-label",kind+"を選ぶ");
    let active=a.options.find(o=>o.id===picked.get(a.id));
    const container=optionContainers(palette,a,"assign");
    const choices=a.options.map(o=>{
      const b=button(container(o),o.name,()=>{
        active=o;picked.set(a.id,o.id);syncPalette();syncRows();
      });
      b.setAttribute("aria-label",o.name);
      return {o,b,count:el("small","",b)};
    });
    function syncPalette(){
      for(const {o,b} of choices)b.setAttribute("aria-pressed",String(active===o));
    }
    palette.addEventListener("rename",()=>{
      for(const {o,b,count} of choices){b.replaceChildren(o.name,count);b.setAttribute("aria-label",o.name)}
      syncRows();
    });
    syncPalette();
    if(!choices.length)el("small","上の「"+a.name+"」の枠で選択肢を追加してください。",palette);
    let syncRows=()=>{};
    const tools=bar(card);
    const search=input(tools,"企画を検索",query,()=>{},"search");
    search.placeholder="企画番号・企画名・場所";
    search.oninput=()=>{query=search.value;paint()};
    const regions=[...new Set(rows.map(r=>r.doc.region).filter(Boolean))];
    select(tools,"資料",[["","全エリア"],...regions.map(r=>[r,r])],region,v=>{region=v;paint()});
    check(tools,"未設定のみ",missing,v=>{missing=v;paint()});
    const total=el("strong","",tools);
    const wrap=el("div","",card);wrap.className="assign-grid";
    const ids=r=>r.blocked?[]:c().changes[r.key]?.[a.id]||[];
    const norm=s=>s.normalize("NFKC").toLowerCase().replace(/\s/g,"");
    function recount(visible){
      total.textContent=visible.length+"件表示 ／ 未設定 "+visible.filter(r=>!ids(r).length).length+"件";
      const counts=new Map();
      for(const r of rows)for(const id of ids(r))counts.set(id,(counts.get(id)||0)+1);
      for(const {o,count} of choices)count.textContent=" "+(counts.get(o.id)||0)+"件";
    }
    function paint(){
      const visible=rows.filter(r=>{
        if(region&&region!==r.doc.region||missing&&ids(r).length)return false;
        const p=effective(r.p,c(),r.blocked?{change:{},reason:'要確認'}:{change:c().changes[r.key]||{}});
        return norm([p.projectName,p.projectNumber,p.location,p.tentNumber,p.organization].join(" ")).includes(norm(query));
      });
      syncRows=()=>{};
      wrap.replaceChildren();
      recount(visible);
      if(!visible.length){
        el("p",rows.length?"条件に一致する企画がありません。":"「資料の登録」で電力シートを登録してください。",wrap);return;
      }
      const table=el("table","",wrap);table.setAttribute("aria-label",a.name+"の割り当て");
      const head=table.createTHead().insertRow(),body=table.createTBody();
      el("th","企画番号・企画名",head);
      const current=el("th","",head);
      el("th","割り当て済み",head);
      const updates=[];
      syncRows=()=>{
        current.textContent=active?"選択中 · "+active.name:kind+"を選択";
        for(const sync of updates)sync();
      };
      for(const r of visible){
        const p=effective(r.p,c(),r.blocked?{change:{},reason:'要確認'}:{change:c().changes[r.key]||{}}),tr=body.insertRow();
        const title=el("th","",tr);title.scope="row";
        el("strong",p.projectNumber+"　"+p.projectName,title);
        const sub=el("small","",title);
        sub.append([r.doc.region,area==="indoor"?p.location:p.tentNumber?"テント "+p.tentNumber:""].filter(Boolean).join(" · ")+" ");
        button(sub,"原本 p."+r.page,()=>showProof(r.doc,r.page,{enabled:false}));
        const b=button(tr.insertCell(),"",()=>{
          if(!active||r.blocked)return;
          snapshot();undoButton.disabled=false;
          const row=c().changes[r.key]??={},old=ids(r),id=active.id;
          ProjectTools.rememberSource(row,r.p);
          const next=old.includes(id)?old.filter(x=>x!==id):a.type==="multi"?[...old,id]:[id];
          if(next.length)row[a.id]=next;else delete row[a.id];
          ProjectTools.cleanup(c(),r.key);
          if(missing)paint();else{sync();recount(visible)}
        });
        const assigned=tr.insertCell();
        function sync(){
          const on=!!active&&ids(r).includes(active.id);
          b.disabled=!active||r.blocked;
          b.setAttribute("aria-label",p.projectNumber+" "+p.projectName+" ／ "+(active?.name||"未選択"));
          b.setAttribute("aria-pressed",String(on));
          b.textContent=r.blocked?"要確認":!active?"—":on?"○":"＋";
          assigned.textContent=a.options.filter(o=>ids(r).includes(o.id)).map(o=>o.name).join("、")||"未設定";
        }
        updates.push(sync);
      }
      syncRows();
    }
    paint();
  }
  let matrix=true,resize;
  const toolbar=document.querySelector(".toolbar");
  new ResizeObserver(()=>root.style.setProperty("--toolbar-height",toolbar.offsetHeight+"px")).observe(toolbar);
  function audit(card){
    const report=ProjectTools.reconcile(rows.map(r=>r.p),c());
    const warnings=report.issues.filter(i=>i.p.area===area);
    for(const r of rows){
      const m=report.matches.get(r.p);
      r.key=m.key;r.blocked=!!m.reason;
      const view=effective(r.p,c(),m);
      for(const conflict of view.conflicts)warnings.push({p:r.p,key:r.key,conflict});
    }
    const summary=el("details","",card);
    summary.className="comparison";
    el("summary","照合結果　"+rows.length+"企画 ／ 要確認 "+warnings.length+"件",summary);
    summary.open=!!warnings.length;
    const labels=new Map(columns());
    for(const {p,key,reason,conflict,ambiguous} of warnings){
      const line=bar(summary);
      const title=p.projectNumber+" "+p.projectName;
      if(conflict){
        const {key:id,local,shared}=conflict;
        el("strong",title+"　"+(labels.get(id)||id)+"が競合しています。設定「"+shared+"」／ 電力シート「"+(local||"なし")+"」",line);
        button(line,"設定の値を維持",()=>{
          snapshot();ProjectTools.rememberSource(c().changes[key],p,id);draw();
        });
        button(line,"電力シートの値に戻す",()=>{
          snapshot();delete c().changes[key][id];ProjectTools.cleanup(c(),key);draw();
        });
      }else{
        el("strong",title+"　"+reason+"。自動適用を保留中です。",line);
        if(!ambiguous&&c().changes[key]?._source&&rows.some(r=>r.p===p)){
          button(line,"同じ企画として確認",()=>{
            if(!confirm("設定を「"+title+"」に結び付けますか？"))return;
            snapshot();c().changes[key]._source.name=p.projectName;draw();
          });
        }
      }
    }
  }
  function draw(){
    resize?.disconnect();
    root.replaceChildren();
    const card=el("article","",root),top=bar(card);
    el("h2","企画情報",top);
    select(top,"区分",[["indoor","屋内"],["outdoor","屋外"]],area,v=>{
      area=v;matrix=true;column="projectName";query=region="";open();
    });
    button(top,"再読込",open);
    const undoButton=button(top,"元に戻す",()=>{
      const old=root.querySelector(".assign-grid");
      Object.assign(c(),undo.pop());resetSelection();draw();
      const grid=root.querySelector(".assign-grid");
      if(grid&&old){grid.scrollLeft=old.scrollLeft;grid.scrollTop=old.scrollTop}
    });
    undoButton.className="undo-edit";undoButton.disabled=!undo.length;
    audit(card);
    attrPanel(card);
    const choices=c().attributes.filter(a=>relevant(a,area));
    const dock=el("div","",card);dock.className="assignment-dock";
    const tabs=bar(dock);tabs.classList.add("edit-tabs");
    if(!choices.length)matrix=false;
    if(matrix&&!choices.some(a=>a.id===column))column=choices[0].id;
    const current=matrix&&choices.find(a=>a.id===column);
    for(const a of choices){
      const tab=button(tabs,a.name,()=>{matrix=true;column=a.id;resetSelection();draw()});
      tab.dataset.tabItem=a.id;
      tab.classList.toggle("active",current===a);
      tab.setAttribute("aria-pressed",String(current===a));
    }
    button(tabs,"企画情報の修正・一括編集",()=>{matrix=false;column="projectName";resetSelection();draw()}).classList.toggle("active",!current);
    if(current?.type==="multi"){
      assignmentGrid(card,current,undoButton);
      el("p","アップロードすると、企画番号・割り当て・修正値が公開されます。",card);
      return;
    }
    el("p","資料ごとにページ順で表示します。修正したセルはオレンジ色になります。企画番号は固定です。アップロードすると修正値と割り当ては公開されます。",card);
    const cols=columns();
    if(current)cols.sort(([x],[y])=>Number(y==="projectName")-Number(x==="projectName")||Number(y===column)-Number(x===column));
    if(!cols.some(([id])=>id===column))column="projectName";
    const a=c().attributes.find(x=>x.id===column);
    const choice=a?.type==="multi";
    const action=bar(dock);
    if(current)el("strong",current.name,action);
    else select(action,"編集する項目",cols,column,v=>{column=v;resetSelection();draw()});
    if(choice){
      if(!a.options.length)el("small","上の「追加項目・選択肢の編集」で選択肢を追加してください。",action);
      select(action,"値",[["","選択してください"],...a.options.map(o=>[o.id,o.name])],value,v=>{value=v;selected.clear();last=null;paint()});
    }else{
      const val=input(action,a?.type==="text"?"内容":"修正値",value,()=>{});
      val.oninput=()=>value=val.value.trim();
    }
    const apply=button(action,a?.type==="multi"?"選択行に追加":"選択行に設定",()=>update("set"));
    if(a?.type==="multi")button(action,"選択した値だけ外す",()=>update("remove"));
    button(action,a?"割り当て解除":"原本に戻す",()=>update("clear"));
    const toolbar=bar(card);
    const q=input(toolbar,"検索",query,()=>{});q.type="search";
    q.oninput=()=>{query=q.value;selected.clear();last=null;paint()};
    const regions=[...new Set(rows.map(r=>r.doc.region).filter(Boolean))];
    select(toolbar,"資料",[["","全エリア"],...regions.map(r=>[r,r])],region,v=>{region=v;selected.clear();last=null;paint()});
    check(toolbar,"未設定のみ",missing,v=>{missing=v;selected.clear();last=null;paint()});
    if(choice)select(toolbar,"設定済みの値",[["","すべて"],...a.options.map(o=>[o.id,o.name])],match,v=>{match=v;selected.clear();last=null;paint()});
    const count=el("small","",toolbar);
    const scroll=el("div","",card);scroll.className="table-scroll";
    scroll.tabIndex=0;scroll.setAttribute("aria-label","企画情報の表を横にスクロール");
    const track=el("div","",scroll);
    const wrap=el("div","",card);wrap.className="sheet-table";
    scroll.onscroll=()=>wrap.scrollLeft=scroll.scrollLeft;
    wrap.onscroll=()=>scroll.scrollLeft=wrap.scrollLeft;
    resize?.disconnect();
    resize=new ResizeObserver(()=>track.style.width=wrap.scrollWidth+"px");
    resize.observe(wrap);
    let visible=[];
    const get=(p,id)=>id.startsWith("extra_")?p.extraFields?.[id]:p.attributes[id]?.join("、")??p[id]??"";
    function update(mode){
      if(!selected.size)return status("編集対象を選択してください。",true);
      if(mode!=="clear"&&!value)return status("値を入力または選択してください。",true);
      snapshot();
      for(const k of selected){
        const row=c().changes[k]??={};
        const source=rows.find(r=>r.key===k).p;
        if(mode!=="clear")ProjectTools.rememberSource(row,source,a?null:column);
        if(mode==="clear")delete row[column];
        else if(a?.type==="multi"){
          const set=new Set(row[column]||[]);
          if(mode==="remove")set.delete(value);else set.add(value);
          if(set.size)row[column]=[...set];else delete row[column];
        }else row[column]=choice?[value]:value;
        ProjectTools.cleanup(c(),k);
      }
      const n=selected.size;selected.clear();last=null;draw();status(n+"件を編集しました。「この端末に適用」で保存してください。");
    }
    function paint(){
      const norm=s=>s.normalize("NFKC").toLowerCase().replace(/\s/g,"");
      visible=rows.map(r=>({...r,view:effective(r.p,c(),r.blocked?{change:{},reason:'要確認'}:{change:c().changes[r.key]||{}})})).filter(r=>
        (!region||r.doc.region===region)&&(!match||c().changes[r.key]?.[column]?.includes(match))&&
        (!missing||!get(r.view,column))&&norm([r.p.projectNumber,...cols.map(([k])=>get(r.view,k))].join(" ")).includes(norm(query)));
      wrap.replaceChildren();
      track.style.width="0";
      if(!visible.length){
        el("p",rows.length?"条件に一致する企画がありません。":"このブラウザーで電力シートを登録すると企画が表示されます。",wrap);
        count.textContent="0件";apply.disabled=true;return;
      }
      const table=el("table","",wrap),head=table.createTHead().insertRow(),body=table.createTBody();
      const all=el("input","",el("th","",head));all.type="checkbox";all.title="表示中の企画をすべて選択";
      el("th","企画番号",head);el("th","原本",head);
      for(const [id,label] of cols){
        const cell=el("th",label,head);
        if(id===column)cell.className="target";
      }
      const checks=[];
      function sync(){
        for(const [box,key,tr] of checks){box.checked=selected.has(key);tr.classList.toggle("selected",box.checked)}
        all.checked=selected.size===visible.filter(r=>!r.blocked).length;all.indeterminate=!!selected.size&&!all.checked;
        count.textContent=visible.length+"件中 "+selected.size+"件選択";apply.disabled=!selected.size;
      }
      all.onchange=()=>{selected=new Set(all.checked?visible.filter(r=>!r.blocked).map(r=>r.key):[]);last=null;sync()};
      let docId=null;
      visible.forEach((r,i)=>{
        if(docId!==r.doc.id){
          docId=r.doc.id;
          const header=body.insertRow().insertCell();header.colSpan=cols.length+3;
          header.className="doc-group";header.textContent=[r.doc.region,r.doc.name].filter(Boolean).join(" ｜ ");
        }
        const tr=body.insertRow(),box=el("input","",tr.insertCell());
        box.type="checkbox";box.disabled=r.blocked;box.setAttribute("aria-label",r.p.projectNumber+" を選択");
        if(!r.blocked)checks.push([box,r.key,tr]);
        tr.insertCell().textContent=r.p.projectNumber+(r.blocked?"（要確認）":"");
        button(tr.insertCell(),"p."+r.page,()=>showProof(r.doc,r.page,{enabled:false}));
        for(const [id] of cols){
          const cell=tr.insertCell();
          cell.textContent=get(r.view,id)||"—";
          if(id===column)cell.classList.add("target");
          if(!r.blocked&&c().changes[r.key]?.[id]!==undefined){
            cell.classList.add("amended");cell.title="元の値："+(get({...r.p,attributes:{}},id)||"なし");
          }
        }
        tr.onclick=e=>{
          if(r.blocked||e.target.closest("button"))return;
          const on=!selected.has(r.key);
          const from=e.shiftKey&&last!==null?last:i;
          for(let n=Math.min(i,from);n<=Math.max(i,from);n++){
            if(visible[n].blocked)continue;
            if(on)selected.add(visible[n].key);else selected.delete(visible[n].key);
          }
          last=i;sync();
        };
      });
      track.style.width=wrap.scrollWidth+"px";
      sync();
    }
    paint();
  }
  return {open,reset(){epoch++;undo=[];resetSelection();editPrefs()}};
}
