// Version 1 uses PBKDF2-HMAC-SHA256 and an independent random salt and IV per save.
const encoder=new TextEncoder();
const bytes=n=>crypto.getRandomValues(new Uint8Array(n));
async function derive(password,salt){
  const material=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt},
    material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
export async function seal(token,password){
  const salt=bytes(16),iv=bytes(12);
  const key=await derive(password,salt);
  const data=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(token));
  return JSON.stringify({version:1,salt:[...salt],iv:[...iv],data:[...new Uint8Array(data)]});
}
export async function unlock(raw,password){
  const record=JSON.parse(raw);
  if(record?.version!==1||record.salt.length!==16||record.iv.length!==12)throw Error("format");
  const key=await derive(password,new Uint8Array(record.salt));
  const data=await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(record.iv)},key,new Uint8Array(record.data));
  return new TextDecoder().decode(data);
}
