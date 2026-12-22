// Shared by the management table, search results and project pages.
(() => {
  const areas=["2,3エリ","催事","石の広場","1エリ","松美池","会館","体芸"];
  function outdoorPreset(){
    const options=areas.flatMap((area,i)=>Array.from(area==="催事"?"ABCDEF":"ABCDEFGHIJ",letter=>({
      id:"area_"+i+"_"+letter,name:area+"-"+letter
    })));
    return {id:"outdoorCircuit",name:"屋外使用系統",area:"outdoor",type:"multi",filter:true,show:true,options};
  }
  function initializeOutdoor(c){
    if(c.outdoorPresetVersion>=2)return;
    const preset=outdoorPreset();
    const existing=c.attributes.find(a=>a.id===preset.id||a.name.trim()===preset.name);
    if(c.outdoorPresetVersion===1){
      if(existing){
        const used=new Set(Object.values(c.changes).flatMap(row=>row[existing.id]||[]));
        existing.options=existing.options.filter(o=>!/^area_1_[G-J]$/.test(o.id)||
          o.name!=="催事-"+o.id.slice(-1)||used.has(o.id));
      }
    }else if(!existing)c.attributes.unshift(preset);
    else if(existing.area==="outdoor"&&existing.name.trim()===preset.name&&existing.type==="multi"&&!existing.options.length)
      existing.options=preset.options;
    c.outdoorPresetVersion=2;
  }
  const config=s=>s.projects||{
    flags:["フラグ1","フラグ2","フラグ3"],indoor:true,rooms:true,region:true,power:true,room:true,
    outdoorPresetVersion:2,attributes:[outdoorPreset()],
    changes:{}
  };
  // Keep exact source numbers for display and storage. Only matching ignores separators.
  const nameKey=v=>String(v??"").normalize("NFKC").toLowerCase().replace(/\s/g,"");
  const numberKey=v=>nameKey(v).replace(/[-‐‑‒–—―−﹣]/g,"")||nameKey(v);
  const identity=p=>JSON.stringify([p.area,String(p.projectNumber??"").trim()]);
  const matchKey=p=>JSON.stringify([p.area,numberKey(p.projectNumber)]);
  // Source deduplication includes the name. Setting reconciliation checks it separately.
  const sourceKey=p=>JSON.stringify([matchKey(p),nameKey(p.projectName)||p.id]);
  const fieldValue=(p,id)=>String((id.startsWith("extra_")?p.extraFields?.[id]:p[id])??"");
  const fieldKey=(id,v)=>id==="approvedPower"?nameKey(v).replace(/[w,]/g,""):nameKey(v);
  function parseId(key){
    const parts=JSON.parse(key);
    if(!Array.isArray(parts)||![2,3].includes(parts.length))throw Error("企画番号を確認してください");
    const [area,projectNumber]=parts.slice(-2);
    return {area,projectNumber};
  }
  function reconcile(records,c){
    const index=new Map(), local=new Map(),used=new Set(),issues=[];
    function add(map,p,item){
      const key=matchKey(p);
      if(!map.has(key))map.set(key,[]);
      map.get(key).push(item);
    }
    for(const p of records)add(local,p,p);
    for(const [key,row] of Object.entries(c.changes))add(index,parseId(key),{key,row});
    const matches=new Map();
    for(const p of records){
      const k=matchKey(p),entries=index.get(k)||[];
      const entry=entries[0],source=entry?.row._source;
      const ambiguous=local.get(k).length>1||entries.length>1;
      const mismatch=source&&nameKey(source.name)!==nameKey(p.projectName)&&
        (!entry.row.projectName||nameKey(entry.row.projectName)!==nameKey(p.projectName));
      if(entry)for(const e of entries)used.add(e.key);
      const reason=ambiguous?"同じ番号の候補が複数あります":mismatch?"企画名が一致しません（設定："+source.name+"）":"";
      const match={key:entry?.key||identity(p),reason,ambiguous,change:reason?{}:entry?.row||{}};
      matches.set(p,match);
      if(reason)issues.push({p,reason,key:match.key,ambiguous});
    }
    for(const entries of index.values())for(const {key,row} of entries){
      if(used.has(key))continue;
      const p=parseId(key),name=row._source?.name;
      const candidates=name?records.filter(r=>r.area===p.area&&nameKey(r.projectName)===nameKey(name)):[];
      issues.push({p:{...p,projectName:name||""},key,reason:candidates.length?
        "同名の企画があります。番号を確認してください（"+candidates.map(r=>r.projectNumber).join("、")+"）":"対応する企画がありません"});
    }
    return {matches,issues};
  }
  function rememberSource(row,p,id){
    row._source??={name:p.projectName,fields:{}};
    if(id)row._source.fields[id]=fieldValue(p,id);
  }
  function cleanup(c,key){
    const row=c.changes[key];
    if(!row)return;
    if(row._source)for(const id of Object.keys(row._source.fields))if(!(id in row))delete row._source.fields[id];
    if(!Object.keys(row).some(id=>id!=="_source"))delete c.changes[key];
  }

  const relevant=(a,area)=>a.area==="both"||a.area===area;
  const standard=["projectName","organization","location","tentNumber","controlRoom","approvedPower","powerDetails","region","otherText"];
  function validate(c){
    const check=(ok,msg)=>{if(!ok)throw Error(msg||"企画情報の設定を確認してください")};
    const name=v=>typeof v==="string"&&v.trim()&&v.length<=80;
    const unique=names=>Array.isArray(names)&&names.every(name)&&new Set(names.map(n=>n.trim())).size===names.length;
    check(unique(c.flags)&&!c.flags.includes('未設定')&&c.flags.length===3,"フラグ名は重複しない3つの名前を指定してください");
    check(["indoor","rooms","region","power","room"].every(k=>typeof c[k]==="boolean"));
    check(Array.isArray(c.attributes)&&unique(c.attributes.map(a=>a.name)),"項目名の空欄や重複を確認してください");
    const attrs=new Map();
    for(const a of c.attributes){
      check(typeof a.id==="string"&&/^(outdoorCircuit|attr_[a-z0-9_-]+)$/.test(a.id)&&!attrs.has(a.id));
      check(["both","indoor","outdoor"].includes(a.area)&&["multi","single","text","number"].includes(a.type));
      check(typeof a.show==="boolean"&&typeof a.filter==="boolean"&&Array.isArray(a.options));
      check(!a.options.some(o=>o.name==="未設定")&&unique(a.options.map(o=>o.name))&&unique(a.options.map(o=>o.id)),"選択肢の空欄や重複を確認してください");
      attrs.set(a.id,a);
    }
    check(c.changes&&typeof c.changes==="object"&&!Array.isArray(c.changes));
    for(const [key,row] of Object.entries(c.changes)){
      const {area,projectNumber:num}=parseId(key);
      check(["indoor","outdoor"].includes(area)&&typeof num==="string"&&num.length>0&&row&&typeof row==="object"&&!Array.isArray(row));
      for(const [k,v] of Object.entries(row)){
        if(k==="_source"){
          check(v&&typeof v.name==="string"&&v.fields&&typeof v.fields==="object"&&!Array.isArray(v.fields));
          for(const [id,prior] of Object.entries(v.fields))check((standard.includes(id)||/^extra_[a-z0-9_]+$/.test(id))&&typeof prior==="string");
          continue;
        }
        const a=attrs.get(k);
        if(a){
          check(relevant(a,area));
          if(a.type==="multi"||a.type==="single"){
            check(Array.isArray(v)&&v.every(id=>a.options.some(o=>o.id===id))&&(a.type==="multi"||v.length<=1));continue;
          }
          if(a.type==="number")check(Number.isFinite(Number(v)),"数値項目の値を確認してください");
        }else check(standard.includes(k)||/^extra_[a-z0-9_]+$/.test(k));
        check(typeof v==="string"&&v.length<=10000);
        if(k==="projectName")check(v.trim(),"企画名を入力してください");
      }
    }
  }
  const clean=s=>String(s??"").normalize("NFKC").toUpperCase().replace(/\s/g,"");
  const hasRoom=p=>!!clean(p.controlRoom)&&!/^(なし|無|-|無し)$/.test(clean(p.controlRoom));
  // Match compound colors before their components, regardless of list order.
  const colors=["紫","赤","青","緑","黄","黒","白","茶","橙","桃","灰","水","オレンジ","ピンク","黄緑","青緑","赤紫","青紫","黄橙"];
  const circuitPattern="("+colors.sort((a,b)=>b.length-a.length).join("|")+")"+String.raw`(?:色)?[-ー]?(\d+)?(?:\((\d+)(?:階|F)\))?`;
  function circuitGroups(p,includeRoom=true){
    const power=clean(p.approvedPower).match(/\d+/g);
    if(power?.every(n=>Number(n)===0))return [["なし"],[]];
    const venue=new Set(),control=new Set();
    let result=venue;
    function add(place,description){
      const rooms=clean(place).split(/[,、・/]/).map(s=>s.match(/^(\d[A-Z])(\d)\d{2}$/));
      const room=rooms[0];
      if(!room||rooms.some(r=>!r||r[1]!==room[1]||r[2]!==room[2])){result.add("その他");return}
      const re=new RegExp(circuitPattern,"g");
      for(const m of description.matchAll(re)){
        const floor=m[3]||room[2];
        result.add(room[1]+"棟"+floor+"階 "+m[1]+(m[2]||""));
        const rest=description.slice(m.index+m[0].length);
        for(const x of rest.match(/^(?:[、,・/と&]\d+(\(\d+(?:階|F)\))?)+/)?.[0]?.matchAll(/(\d+)(?:\((\d+)(?:階|F)\))?/g)||[])
          result.add(room[1]+"棟"+(x[2]||room[2])+"階 "+m[1]+x[1]);
      }
    }
    const controls=[];
    let desc=clean(p.powerDetails);
    desc=desc.replace(/\(控室[:：]?((?:[^()]|\([^()]*\))*)\)/g,(_,part)=>{
      controls.push(part);
      return "";
    });
    const [main,room]=desc.split(/控室:?/);
    add(p.location,main);
    if(room)controls.push(room);
    result=control;
    if(includeRoom&&hasRoom(p))for(const detail of controls)add(p.controlRoom,detail);
    return [[...venue],[...control]];
  }
  function circuits(p,includeRoom=true){
    return [...new Set(circuitGroups(p,includeRoom).flat())];
  }
  function effective(raw,c,match=reconcile([raw],c).matches.get(raw)){
    const {change,reason}=match;
    const p={...raw,extraFields:{...raw.extraFields},attributes:{},circuits:[]};
    p.sourceName=raw.projectName;p.matchWarning=reason;p.ambiguous=match.ambiguous;
    p.conflicts=[];
    for(const [key,v] of Object.entries(change)){
      if(key==="_source"||(!key.startsWith("extra_")&&!standard.includes(key)))continue;
      const local=fieldValue(raw,key),before=change._source?.fields?.[key];
      if(fieldKey(key,local)!==fieldKey(key,v)&&
         (before===undefined||fieldKey(key,before)!==fieldKey(key,local))){
        p.conflicts.push({key,local,shared:v,before});
      }
      if(key.startsWith("extra_"))p.extraFields[key]=v;
      else if(standard.includes(key))p[key]=v;
    }
    for(const a of c.attributes){
      if(!relevant(a,p.area))continue;
      const value=change[a.id];
      p.attributes[a.id]=Array.isArray(value)?a.options.filter(o=>value.includes(o.id)).map(o=>o.name):value?[value]:[];
    }
    if(p.area==="indoor"&&c.indoor){
      const [venue,control]=circuitGroups(p,c.rooms);
      p.circuits=[...new Set([...venue,...control])];
      p.circuitLines=[...venue,...control.map(x=>"控室："+x)];
    }
    return p;
  }
  globalThis.ProjectTools={sourceKey,nameKey,numberKey,matchKey,parseId,reconcile,rememberSource,cleanup,areas,config,initializeOutdoor,identity,validate,relevant,standard,hasRoom,circuits,effective};
})();
