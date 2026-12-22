function createFilters({input,state,results,render,safe,isLargePowerProject,formatApprovedPower}){
  const $=id=>document.getElementById(id);
  const {config,matchKey,nameKey,hasRoom}=ProjectTools;
  const settings=()=>config(Sopo.active);
  const panel=$("more-panel"),more=$("more-filter"),chips=$("filter-chips");
  const key=Sopo.key+":search",flagKey=Sopo.key+":flags:";
  let selected=[],buttons=[],lastSchema="";
  const flagId=p=>Sopo.key+":personal:"+JSON.stringify([matchKey(p),nameKey(p.sourceName??p.projectName)]);
  function migrate(records){
    try{
      const byKey=new Map(records.filter(p=>!p.ambiguous).map(p=>[matchKey(p),p]));
      for(const key of Object.keys(localStorage).filter(k=>k.startsWith(flagKey))){
        const project=byKey.get(matchKey(ProjectTools.parseId(key.slice(flagKey.length))));
        if(!project)continue;
        const id=flagId(project);
        localStorage.setItem(id,String((Number(localStorage.getItem(id))|Number(localStorage.getItem(key)))&7));
        localStorage.removeItem(key);
      }
    }catch{}
  }
  const flags=p=>{
    try{return Number(localStorage.getItem(flagId(p)))&7}catch{return 0}
  };
  function flagsHtml(p){
    const mask=flags(p),idx=buttons.push(p)-1;
    return '<div class="flag-set">'+settings().flags.map((label,i)=>
      `<button type="button" data-project="${idx}" data-flag="${i}" class="flag f${i}" aria-label="${safe(label)}" title="${safe(label)}" aria-pressed="${!!(mask&(1<<i))}"><svg width="20" height="22" viewBox="0 0 22 24" aria-hidden="true"><path d="M4 22V3" fill="none"/><path d="M4 4Q8 1 12 4T20 4V15Q16 18 12 15T4 15Z"/></svg></button>`).join("")+'</div>';
  }
  results?.addEventListener("click",e=>{
    const b=e.target.closest("[data-flag]");
    if(!b)return;
    const p=buttons[Number(b.dataset.project)],bit=1<<Number(b.dataset.flag);
    const next=flags(p)^bit,id=flagId(p);
    try{
      if(next)localStorage.setItem(id,String(next));else localStorage.removeItem(id);
    }catch{alert("フラグを保存できません。ブラウザーの保存設定を確認してください。");return}
    b.setAttribute("aria-pressed",String(!!(next&bit)));
    if(panel&&selected.some(x=>x[0]==="flags"))render();
  });
  function restore(){
    if(!panel)return;
    try{
      const saved=JSON.parse(sessionStorage.getItem(key));
      if(!saved)return;
      input.value=saved.q;
      state.filter=saved.area;
      selected=saved.filters;
    }catch{}
  }
  function remember(){
    try{sessionStorage.setItem(key,JSON.stringify({q:input.value,area:state.filter,filters:selected}))}catch{}
  }
  const unique=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja",{numeric:true}));
  function power(p){
    const nums=formatApprovedPower(p.approvedPower).match(/\d[\d,]*(?:\.\d+)?/g);
    if(!nums)return "未検出";
    if(isLargePowerProject(p))return "大電力";
    return nums.some(n=>Number(n.replaceAll(",",""))>0)?"通常電力":"0W";
  }
  function choices(records){
    const c=settings();
    const groups=[
      ["flags","フラグ", [...c.flags,"未設定"],p=>{
        const mask=flags(p);return mask?c.flags.filter((_,i)=>mask&(1<<i)):["未設定"];
      }],
      ["power","許可電力",c.power?["大電力","通常電力","0W","未検出"]:["大電力"],p=>[power(p)]],
      ["region","エリア",c.region?unique(records.map(p=>p.region)):[],p=>[p.region]],
      ["room","控室",c.room?["あり","なし"]:[],p=>[hasRoom(p)?"あり":"なし"]]
    ];
    const indoor=c.indoor?records.filter(p=>p.area==="indoor"):[];
    if(indoor.length){
      const options=unique(indoor.flatMap(p=>p.circuits));
      if(indoor.some(p=>!p.circuits.length))options.push("未設定");
      groups.push(["circuits","屋内使用系統",options.map(x=>"屋内 ｜ "+x),
        p=>p.area==="indoor"?(p.circuits.length?p.circuits:["未設定"]).map(x=>"屋内 ｜ "+x):[]]);
    }
    for(const a of c.attributes){
      if(a.type!=="multi")continue;
      const values=p=>{
        const assigned=p.attributes[a.id];
        if(!assigned)return [];
        if(!assigned.length)return ["未設定"];
        return assigned;
      };
      const opts=unique(records.flatMap(values));
      groups.push([a.id,a.name,opts,values,a.type]);
    }
    return groups.filter(g=>g[2].length);
  }
  const has=(id,val)=>selected.some(([k,v])=>k===id&&v===val);
  function toggle(id,val){
    selected=has(id,val)?selected.filter(([k,v])=>k!==id||v!==val):[...selected,[id,val]];
    render();
  }
  function filter(records){
    if(!panel)return records;
    const groups=choices(records);
    const schema=JSON.stringify(groups);
    if(records.length)selected=selected.filter(([k,v])=>groups.some(g=>g[0]===k&&g[2].includes(v)));
    document.querySelectorAll(".filter").forEach(b=>{
      b.classList.toggle("active",state.filter===b.dataset.filter);
      b.setAttribute("aria-pressed",String(state.filter===b.dataset.filter));
    });
    if(schema!==lastSchema){
      lastSchema=schema;panel.replaceChildren();
      for(const [id,title,options,,kind] of groups){
        const field=document.createElement("fieldset"),legend=document.createElement("legend");
        legend.textContent=title;field.append(legend);
        if(kind||id==="circuits"||options.length>8){
          const select=document.createElement("select");
          select.setAttribute("aria-label",title);
          select.add(new Option("選択して追加",""));
          for(const value of options)select.add(new Option(id==="circuits"?value.replace(/^屋内 ｜ /,""):value,value));
          select.onchange=()=>{const v=select.value;select.value="";if(v&&!has(id,v))toggle(id,v)};
          field.append(select);
        }else options.forEach((value,i)=>{
          const b=document.createElement("button");b.type="button";b.textContent=value;
          b.dataset.group=id;b.dataset.val=value;
          if(id==="flags"&&i<3)b.className="colored f"+i;
          b.onclick=()=>toggle(id,value);field.append(b);
        });
        panel.append(field);
      }
      const done=document.createElement("button");done.textContent="閉じる";done.onclick=()=>more.click();panel.append(done);
    }
    for(const b of panel.querySelectorAll("[data-group]"))b.setAttribute("aria-pressed",String(has(b.dataset.group,b.dataset.val)));
    more.textContent="その他"+(selected.length?" ("+selected.length+")":"")+(panel.hidden?" ▾":" ▴");
    more.setAttribute("aria-expanded",String(!panel.hidden));
    chips.replaceChildren();
    for(const [id,val] of selected){
      const b=document.createElement("button");
      const [,title]=groups.find(g=>g[0]===id&&g[2].includes(val))||[];
      b.textContent=(id==="circuits"?"":(title||"")+"：")+val+" ×";
      b.onclick=()=>toggle(id,val);chips.append(b);
    }
    if(selected.length||state.filter!=="all"){
      const reset=document.createElement("button");reset.textContent="絞り込み解除";
      reset.onclick=()=>{selected=[];state.filter="all";render()};chips.append(reset);
    }
    remember();
    const conditions=new Map();
    for(const [id,val] of selected){
      if(!conditions.has(id))conditions.set(id,[]);
      conditions.get(id).push(val);
    }
    const reads=new Map(groups.map(([id,,,fn])=>[id,fn]));
    return records.filter(p=>(state.filter==="all"||state.filter===p.area)&&
      [...conditions].every(([id,vs])=>reads.get(id)?.(p).some(v=>vs.includes(v))));
  }
  if(panel){
    restore();
    more.onclick=()=>{panel.hidden=!panel.hidden;render()};
    window.addEventListener("pageshow",e=>{if(e.persisted){restore();render()}});
    window.addEventListener("storage",e=>{if(e.key?.startsWith(Sopo.key+":personal:"))render()});
  }
  return {migrate,filter,flagsHtml,reset:()=>{buttons=[]}};
}
