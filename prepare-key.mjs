// Local only. Never serve the project root with token/ accessible.
import fs from "node:fs";
import {randomBytes} from "node:crypto";
import {seal,unlock} from "./token-store.js";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const passwordPath="token/publish-password.txt";
const files=fs.readdirSync("token").filter(name=>/\.txt$/i.test(name)&&name!=="publish-password.txt");
if(files.length!==1)throw Error("token フォルダにはトークンのtxtを1件だけ置いてください。");
const token=fs.readFileSync("token/"+files[0],"utf8").trim();
if(!/^github_pat_[a-zA-Z0-9_]+$/.test(token))throw Error("Fine-grained token を確認してください。");
const custom=process.argv.includes("--password-stdin");
if(custom&&!process.argv.includes("--rotate"))throw Error("変更には --rotate が必要です。");
let password;
if(custom){
  const [first,second]=fs.readFileSync(0,"utf8").split(/\r?\n/);
  if(!first||first!==second)throw Error("入力が一致しません。変更はありません。");
  if(Array.from(first.trim()).length<6||first===token||first!==first.trim())throw Error("前後の空白を避け、6文字以上の専用パスワードを設定してください。");
  password=first;
}else password=randomBytes(24).toString("base64url");
const ciphertext=await seal(token,password);
if(await unlock(ciphertext,password)!==token)throw Error("暗号化の確認に失敗しました。");
const output="publish-key.json";
if((fs.existsSync(passwordPath)||fs.existsSync(output))&&!process.argv.includes("--rotate"))
  throw Error("再発行時は --rotate を指定してください。");
const stamp=Date.now();
const tmp="token/envelope-"+stamp+".tmp";
fs.writeFileSync(tmp,ciphertext+"\n",{flag:"wx"});
if(fs.existsSync(output))fs.copyFileSync(output,"token/envelope-"+stamp+".bak",fs.constants.COPYFILE_EXCL);
const backup=passwordPath+"."+stamp+".bak";
if(fs.existsSync(passwordPath))fs.renameSync(passwordPath,backup);
try{
  if(!custom)fs.writeFileSync(passwordPath,password+"\n",{mode:0o600,flag:"wx"});
  fs.renameSync(tmp,output);
}catch(err){
  if(fs.existsSync(backup))fs.renameSync(backup,passwordPath);
  throw err;
}
console.log(custom?"変更しました。新しいパスワードは保存されません。publish-key.json を本体側でコミット・プッシュしてください。":"公開用パスワードは token/publish-password.txt に保存しました。");
