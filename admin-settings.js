function formatSettingsVersion(savedAt) {
  const date = new Date(savedAt);
  if (!savedAt || !Number.isFinite(date.getTime())) return "ver.--/--/--/--:--";
  const jst = new Date(date.getTime() + 9 * 3600000).toISOString();
  return "ver." + jst.slice(2, 10).replaceAll("-", "/") + "/" + jst.slice(11, 16);
}

(() => {
  const key = "sopo.admin.v1:" + (typeof location === "undefined" ? "" : new URL(".",location.href).pathname);
  function template(outdoor) {
    const fields = [
      ["projectNumber","企画番号",130,265,155,56],
      ["projectName","企画名",285,265,300,56],
      ["organization","団体名",585,265,300,56],
      ["place",outdoor?"テント番号":"実施場所",130,360,350,57],
      ["controlRoom","控室",480,360,405,57],
      ["approvedPower","許可電力",130,457,165,57],
      ["powerDetails",outdoor?"電ドラ情報":"使用系統",295,457,590,57]
    ].map(([id,label,x,y,w,h])=>({id,label,x,y,w,h}));
    const anchors={
      projectNumber:["企画番号",143,256], projectName:["企画名",300,256],
      organization:["団体名",596,256], place:["企画実施場所",143,352],
      controlRoom:["控室",494,352], approvedPower:["使用許可電力",143,448],
      powerDetails:[outdoor?"使用電ドラ":"使用系統",306,448]
    };
    for(const f of fields){
      const [anchor,x,y]=anchors[f.id];
      Object.assign(f,{anchor,dx:f.x-x,dy:f.y-y});
      if(y===256)Object.assign(f,{bottomAnchor:"企画実施場所",bottomGap:-31});
    }
    return {enabled:true, follow:true, marker:"企画名", fields};
  }
  const defaults = {
    schema:1, savedAt:null, indoorWatts:1600, outdoorWatts:400,
    indoorInclusive:false, outdoorInclusive:true,
    indoor:template(false), outdoor:template(true),
    guide:{
  "notice": "",
  "title": "導入の方法と使い方",
  "intro": "企画番号、企画名、キーワード、テント番号などの電力シートに記載してあるあらゆる情報から企画を検索できます",
  "heading": "Sopo Denki Search System とは",
  "about": "雙峰祭中、企画の確認を迅速に得るためのオフライン検索ツールです。あらかじめ、スマートフォンやPCに電力シートと配線図を登録しておくことで、オフラインで企画情報・電力シート・配線図にアクセスできます。",
  "tips": [
    {
      "title": "iPhone / iPad (Safari)",
      "body": "画面下の共有ボタン（四角から上矢印）をタップし、メニューから「ホーム画面に追加」を選びます。"
    },
    {
      "title": "Android (Chrome)",
      "body": "下のボタンを押すか、右上のメニュー（︙）から「アプリをインストール」または「ホーム画面に追加」を選びます。"
    },
    {
      "title": "PC (Chrome / Edge)",
      "body": "アドレスバー右端のインストールアイコン（またはブラウザーメニューの「アプリとしてインストール」）をクリックします。"
    }
  ],
  "steps": [
    {
      "title": "アプリをホーム画面に追加（推奨）",
      "body": "現場でオフライン利用するため、ホーム画面に追加してからご利用ください。追加後は、ホーム画面のアイコンから直接検索画面が開きます。",
      "list": "屋内はW超\n屋外はW以上",
      "note": ""
    },
    {
      "title": "電力シート・配線図を登録する",
      "body": "検索画面の「資料の登録」タブからPDFファイルを登録します。",
      "list": "電力シート: PDFから企画情報（番号・企画名・許可電力など）を自動抽出し、企画ページを作成します。\n配線図: 登録すると企画名のあるページを自動検出し、企画詳細から直接該当ページが開きます。",
      "note": "※登録した資料はこの端末のブラウザー内だけに安全に保存され、外部サーバーへ送信されることはありません。"
    },
    {
      "title": "企画を検索する",
      "body": "「企画を探す」タブで、企画番号・企画名・テント番号・教室名などから瞬時に検索できます。企画個別ページでは電力シート内の企画情報、電力シートの原本、配線図が確認できます。配線図、電力シートは、左右の矢印で前後の図を確認できます。",
      "list": "",
      "note": ""
    }
  ]
}
  };
  function validate(s) {
    const check=(ok,msg)=>{if(!ok) throw Error(msg)};
    const encoded=JSON.stringify(s);
    check(encoded&&new TextEncoder().encode(encoded).length<=800000&&!/github_pat_|"(__proto__|constructor|prototype)"\s*:/i.test(encoded),"設定の内容またはサイズが不正です");
    const str=v=>typeof v==="string" && v.length<=10000;
    check(s?.schema===1 && (s.savedAt===null || (str(s.savedAt)&&Number.isFinite(Date.parse(s.savedAt)))),"設定の形式が違います");
    for(const area of ["indoor","outdoor"]){
      const t=s[area], watts=s[area+"Watts"];
      check(Number.isFinite(watts)&&watts>=0&&typeof s[area+"Inclusive"]==="boolean","電力は0以上で指定してください");
      check(typeof t?.enabled==="boolean"&&typeof t.follow==="boolean"&&str(t.marker)&&Array.isArray(t.fields),"読み取り設定が不正です");
      const ids=new Set(), labels=new Set();
      for(const f of t.fields){
        check(str(f.id)&&!["__proto__","constructor","prototype"].includes(f.label?.trim())&&(defaults[area].fields.some(a=>a.id===f.id)||/^extra_[a-z0-9_]+$/.test(f.id))&&!ids.has(f.id),"項目IDが不正です");
        check(str(f.label)&&f.label.trim()&&!labels.has(f.label.trim()),"項目名は空欄や重複を避けてください");
        if(f.anchor!==undefined){
          check(str(f.anchor)&&f.anchor.trim()&&[f.dx,f.dy].every(n=>Number.isFinite(n)&&Math.abs(n)<=1000),"基準文字列と相対位置を確認してください");
        }
        if(f.bottomAnchor!==undefined){
          check(f.anchor&&str(f.bottomAnchor)&&f.bottomAnchor.trim()&&Number.isFinite(f.bottomGap)&&Math.abs(f.bottomGap)<=1000,"下端の基準と距離を確認してください");
        }
        ids.add(f.id); labels.add(f.label.trim());
        check([f.x,f.y,f.w,f.h].every(Number.isFinite)&&f.x>=0&&f.y>=0&&f.w>=5&&f.h>=5&&f.x+f.w<=1000&&f.y+f.h<=1000,"枠を用紙内に収めてください");
      }
      check(ids.has("projectName")&&ids.has("projectNumber"),"企画番号と企画名は必須です");
    }
    if(s.projects!==undefined){
      globalThis.ProjectTools.validate(s.projects);
      // Discard only the unused placeholder from older published or local settings.
      const items=s.projects;
      items.attributes=items.attributes.filter(a=>!(
        a.id==="outdoorCircuit" && a.name==="屋外使用系統" && !a.options.length &&
        !Object.values(items.changes).some(row=>row[a.id]!==undefined)
      ));
      for(const item of s.projects.attributes){
        if(item.type==="single")item.type="multi";
        if(item.type==="number")item.type="text";
        item.filter=item.type==="multi";
        item.show=true;
      }
    }
    const g=s.guide;
    check(g.notice===undefined||str(g.notice),"自由記入欄を確認してください");
    check([g.title,g.intro,g.heading,g.about].every(str)&&g.title.trim()&&Array.isArray(g.steps)&&g.steps.length&&Array.isArray(g.tips)&&g.tips.length===3,"使い方の設定を確認してください");
    for(const a of [...g.steps,...g.tips]) check(str(a.title)&&a.title.trim()&&str(a.body),"見出しを入力してください");
    for(const a of g.steps) check(str(a.list)&&str(a.note),"説明の形式が違います");
    return s;
  }
  const cacheKey=key+":published.json";
  const repo="mizuk-urage/sopo_denki_search_system_key";
  function applyPublished(data){
    const published=data||defaults;
    let active=published;
    try{
      const local=JSON.parse(localStorage.getItem(key));
      if(local && local.base===published.savedAt)active=validate(local.settings);
    }catch{if(typeof window!=="undefined")Sopo.warning="端末設定を読み込めませんでした。"}
    Object.assign(Sopo,{active,published,remote:data});
    globalThis.sopoAdminSettings=active;
  }
  function validatePublished(data){
    validate(data);
    if(!data.savedAt)throw Error("設定の保存日時がありません");
    return data;
  }
  function remember(data){
    validatePublished(data);
    try{localStorage.setItem(cacheKey,JSON.stringify(data))}
    catch{Sopo.warning="公開設定をオフライン用に保存できませんでした。"}
    applyPublished(data);
  }
  async function sync(){
    if(typeof window==="undefined"||typeof location==="undefined"||location.protocol==="file:"||!navigator.onLine)return;
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),3500);
    try{
      const response=await fetch("https://raw.githubusercontent.com/"+repo+"/main/settings.json",{
        signal:abort.signal,credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"
      });
      if(!response.ok||Number(response.headers.get("content-length"))>800000)throw Error();
      const raw=await response.text();
      if(new TextEncoder().encode(raw).length>800000)throw Error();
      const fetched=validatePublished(JSON.parse(raw));
      // GitHub's raw endpoint can still return the previous file immediately after upload.
      if(Sopo.remote&&Date.parse(fetched.savedAt)<Date.parse(Sopo.remote.savedAt))return;
      remember(fetched);
    }catch{
      if(!navigator.onLine)return;
      // Do not keep using an obsolete public configuration after an online failure.
      try{localStorage.removeItem(cacheKey)}catch{}
      applyPublished(null);
      Sopo.warning="公開設定が取得できないか、内容に不備があります。本体の初期設定を使用しています。";
    }
    finally{clearTimeout(timer)}
  }
  function desktop(){
    return !navigator.userAgentData?.mobile && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
      && !(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1)
      && (/Windows NT|Macintosh|X11|CrOS/i.test(navigator.userAgent)
          || matchMedia("(any-hover: hover) and (any-pointer: fine)").matches);
  }
  function placeText(record){
    if(record.area!=="outdoor")return record.location||"";
    const number=String(record.tentNumber||record.location||"").trim().replace(/(?:\s*テント)+$/u,"").trim();
    return /^(なし|無|[-－—]|)$/u.test(number)?"":number+" テント";
  }
  const Sopo=globalThis.Sopo={placeText,key,defaults,validate,desktop,repo,remember,warning:""};
  applyPublished(null);
  try{
    const cached=JSON.parse(localStorage.getItem(cacheKey));
    if(cached)applyPublished(validatePublished(cached));
  }catch{}
  Sopo.ready=sync();
})();
