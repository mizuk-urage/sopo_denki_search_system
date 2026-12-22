// Practice state stays in this module. The demo never writes to the editor or storage.
export function setupOverview(draft,openTab){
  const root=document.getElementById("overview");
  const frame=root.querySelector("#sample-frame");
  const paper=frame.parentElement;
  const choices=[...root.querySelectorAll(".sample-choices button")];
  const rows=[...root.querySelectorAll(".sample-grid tbody tr")];
  let selected,assignments,rect,drag;
  function paint(){
    choices.forEach((button,i)=>button.setAttribute("aria-pressed",String(i===selected)));
    const name=choices[selected].textContent;
    root.querySelector("#sample-choice").textContent=name;
    rows.forEach((row,i)=>{
      const button=row.querySelector("button");
      const assigned=assignments[i].has(selected);
      button.textContent=assigned?"○":"＋";
      button.setAttribute("aria-pressed",String(assigned));
      button.setAttribute("aria-label",row.cells[0].textContent+" "+name);
      row.cells[2].textContent=choices.filter((_,j)=>assignments[i].has(j)).map(b=>b.textContent).join("、")||"なし";
    });
  }
  function position(r){
    const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
    const left=clamp(r.left,0,100-r.width),top=clamp(r.top,0,100-r.height);
    rect={left,top,width:r.width,height:r.height};
    for(const [key,value] of Object.entries(rect))frame.style[key]=value+"%";
  }
  function move(start,x,y,resize){
    if(resize){
      const width=Math.max(12,Math.min(100-start.left,start.width+x));
      const height=Math.max(18,Math.min(100-start.top,start.height+y));
      position({...start,width,height});
    }else position({...start,left:start.left+x,top:start.top+y});
  }
  frame.onpointerdown=e=>{
    if(e.button!==0||drag)return;
    frame.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,start:rect,x:e.clientX,y:e.clientY,resize:e.target.tagName==="I"};
  };
  frame.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    move(drag.start,100*(e.clientX-drag.x)/paper.clientWidth,100*(e.clientY-drag.y)/paper.clientHeight,drag.resize);
  };
  frame.onlostpointercapture=()=>{drag=null};
  frame.onkeydown=e=>{
    const step={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-2],ArrowDown:[0,2]}[e.key];
    if(step){e.preventDefault();move(rect,...step,e.shiftKey)}
  };
  function reset(){
    selected=0;
    assignments=[new Set(),new Set([1])];
    position({left:16,top:33,width:28,height:36});
    paint();
  }
  choices.forEach((button,i)=>button.onclick=()=>{selected=i;paint()});
  rows.forEach((row,i)=>row.querySelector("button").onclick=()=>{
    const set=assignments[i];
    if(set.has(selected))set.delete(selected);else set.add(selected);
    paint();
  });
  root.querySelector("#reset-demo").onclick=reset;
  reset();
  for(const b of root.querySelectorAll("[data-open]"))b.onclick=()=>openTab(b.dataset.open);
  return ()=>{
    const s=draft();
    root.querySelector("#example-watts").textContent=[["indoor","屋内"],["outdoor","屋外"]].map(([k,title])=>{
      const n=s[k+"Watts"];
      return title+" "+(Number.isFinite(n)?n+"W"+(s[k+"Inclusive"]?"以上":"超"):"未入力");
    }).join(" ／ ");
    root.querySelector("#example-heading").textContent=s.guide.steps[0]?.title||"見出し未入力";
  };
}
