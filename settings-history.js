// Public history reads use immutable blob IDs. Publishing advances main only after
// the new settings and all required snapshots have been prepared together.
const conflict="GitHub上の設定が変更されています。公開版を再読み込みして変更点を確認してください。";
const limit=800000;
const current="settings.json";
const isSnapshot=file=>file.type==="blob"&&/^history\/[^/]+\.json$/.test(file.path);

export function cleanName(value){
  return String(value??"").normalize("NFKC").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,"_")
    .trim().replace(/[. ]+$/,"").slice(0,36).replace(/[\uD800-\uDBFF]$/,"");
}
export function filename(settings){
  const stamp=new Date(Date.parse(settings.savedAt)+9*3600000).toISOString()
    .slice(0,23).replace("T","_").replace(/[:.]/g,"-");
  return stamp+"_"+(cleanName(settings.versionName)||"名称なし")+".json";
}

async function request(path,token,body,method="POST"){
  const headers={Accept:"application/vnd.github+json"};
  if(token)headers.Authorization="Bearer "+token;
  if(body)headers["Content-Type"]="application/json";
  const res=await fetch("https://api.github.com/repos/"+Sopo.repo+"/git/"+path,{
    headers,credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",
    signal:AbortSignal.timeout(30000),method:body?method:"GET",body:body?JSON.stringify(body):undefined
  });
  if(res.status===409||res.status===422)throw Error(conflict);
  if(!res.ok)throw Error("GitHubからの応答 "+res.status+"。"+(token?
    "トークンの有効期限、対象リポジトリ、書き込み権限、ブランチの保護設定を確認してください。":
    "公開設定の場所や通信状況を確認し、時間をおいてお試しください。"));
  return res.json();
}
async function files(ref,token){
  const result=await request("trees/"+ref+"?recursive=1",token);
  if(result.truncated||!Array.isArray(result.tree))throw Error("設定の一覧をすべて取得できませんでした。");
  return result.tree;
}
export async function historyList(){
  const tree=await files("main");
  const active=tree.find(f=>f.type==="blob"&&f.path===current);
  const snapshots=tree.filter(isSnapshot).sort((a,b)=>a.path<b.path?1:a.path>b.path?-1:0);
  const match=snapshots.find(f=>f.sha===active?.sha);
  if(active&&!match)snapshots.unshift(active);
  return snapshots.map(f=>({...f,label:(f.sha===active?.sha?"公開中 ｜ ":"")+f.path.replace(/^history\//,"")}));
}
export async function readVersion(file,token){
  if(!file||file.type!=="blob"||!(/^[a-f0-9]{40}$/.test(file.sha))||file.size>limit||
     (file.path!==current&&!isSnapshot(file)))throw Error("設定ファイルを確認できません。");
  const blob=await request("blobs/"+file.sha,token);
  if(blob.encoding!=="base64"||blob.size>limit)throw Error("設定ファイルの形式やサイズを確認してください。");
  const raw=new TextDecoder().decode(Uint8Array.from(atob(blob.content),c=>c.charCodeAt(0)));
  const data=Sopo.validate(JSON.parse(raw));
  if(!data.savedAt)throw Error("公開日時がない設定です。");
  return data;
}

export async function sendSettings(token,next,name){
  const parent=(await request("ref/heads/main",token)).object.sha;
  const base=(await request("commits/"+parent,token)).tree.sha;
  const tree=await files(base,token);
  const active=tree.find(f=>f.path===current);
  const paths=new Set(tree.map(f=>f.path));
  const updates=[];
  const entry=(path,source)=>({path,type:"blob",mode:"100644",...source});
  function archive(data,source){
    const path="history/"+filename(data);
    let candidate=path,n=1;
    while(paths.has(candidate))candidate=path.slice(0,-5)+"_"+(++n)+".json";
    paths.add(candidate);
    updates.push(entry(candidate,source));
  }
  let previous;
  if(active){
    previous=await readVersion(active,token);
    if(JSON.stringify(previous)!==JSON.stringify(Sopo.remote))throw Error(conflict);
    if(!tree.some(f=>isSnapshot(f)&&f.sha===active.sha))archive(previous,{sha:active.sha});
  }else if(Sopo.remote)throw Error(conflict);
  const versionName=cleanName(name);
  if(previous&&JSON.stringify(previous)===JSON.stringify(next)&&versionName===(previous.versionName||"")&&!updates.length)
    return {data:previous,message:"この設定はアップロード済みです。"};
  const time=Math.max(Date.now(),previous?Date.parse(previous.savedAt)+1:0);
  const data=Sopo.validate({...next,verifiedAppVersion:"1.10.0",savedAt:new Date(time).toISOString(),versionName});
  const content=JSON.stringify(data)+"\n";
  if(new TextEncoder().encode(content).length>limit)throw Error("設定ファイルが大きすぎます。");
  updates.push(entry(current,{content}));
  archive(data,{content});
  const root=await request("trees",token,{base_tree:base,tree:updates});
  const commit=await request("commits",token,{message:"管理設定を更新 "+filename(data),tree:root.sha,parents:[parent]});
  await request("refs/heads/main",token,{sha:commit.sha,force:false},"PATCH");
  return {data,message:"アップロードしました。履歴に "+filename(data)+" を保存しました。"};
}

