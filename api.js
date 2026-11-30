'use strict';
const Archive = (() => {
  const partSize=4*1024*1024;
  const transfers=new Map();
  let token='', expiryTimer;
  function bytes64(bytes) {
    const pieces=[];
    for(let i=0;i<bytes.length;i+=32768)pieces.push(String.fromCharCode(...bytes.subarray(i,i+32768)));
    return btoa(pieces.join(''));
  }
  async function digest(blob) {
    const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function call(side,action,details={}) {
    const url=globalThis.libraryEndpoints[side];
    if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))
      throw Error('The library is awaiting its Google Drive connection.');
    const timeout=['login','catalog'].includes(action)?15000:90000;
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({...details,action,token}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeout)});
    if(!response.ok)throw Error('The account is unavailable.');
    const answer=await response.json();
    if(!answer.ok){const e=Error(answer.message);e.code=answer.code;throw e;}
    return answer.value;
  }
  async function either(action,data) {
    try{return await call('primary',action,data);}
    catch(e){if(e.code==='auth'||e.code==='forbidden')throw e;return call('backup',action,data);}
  }
  async function login(key,owner=false) {
    const result=await either('login',{key,owner});
    token=result.token;
    clearTimeout(expiryTimer);
    expiryTimer=setTimeout(()=>window.dispatchEvent(new Event('archive-expired')),Math.max(0,Number(token.split('.')[1])-Date.now()));
    return result.role;
  }
  function logout() {
    if(token)Promise.allSettled(['primary','backup'].map(side=>call(side,'logout')));
    token='';clearTimeout(expiryTimer);transfers.clear();
  }
  async function read(row,table,progress) {
    const active=token;
    for(const side of ['primary','backup']){
      try{
        const chunks=[];
        for(let start=0;start<row.size;start+=partSize){
          if(token!==active)throw Error('Session changed.');
          const encoded=await call(side,'read',{id:row.id,table,sha:row.sha,start});
          const decoded=atob(encoded),bytes=new Uint8Array(decoded.length);
          for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);
          if(bytes.length!==Math.min(row.size-start,partSize))throw Error('Incomplete file.');
          chunks.push(bytes);
          progress?.(Math.floor(100*(start+bytes.length)/row.size));
        }
        const blob=new Blob(chunks,{type:mimes[suffix(row.filename)] || 'application/octet-stream'});
        if(await digest(blob)!==row.sha)throw Error('File verification failed.');
        if(token!==active)throw Error('Session changed.');
        return blob;
      }catch(e){if(side==='backup'||token!==active||e.code==='auth')throw e;}
    }
  }
  async function upload(blob,name,progress) {
    if(blob.size>256*1024*1024)throw Error('Choose a file up to 256 MiB.');
    const details={name,size:blob.size,sha:await digest(blob)}, receipts={};
    const key=JSON.stringify(details);
    let saved=transfers.get(key);
    if(!saved || saved.until<Date.now()){saved={until:Date.now()+23*3600000};transfers.set(key,saved);}
    for(const [index,side] of ['primary','backup'].entries()){
      const stage=saved[side] || (saved[side]={...await call(side,'begin',details),offset:0});
      const {ticket}=stage;
      let offset=stage.offset;
      while(offset<blob.size){
        const bytes=new Uint8Array(await blob.slice(offset,offset+partSize).arrayBuffer());
        const data={ticket,start:offset,bytes:bytes64(bytes)};
        let result;
        try{result=await call(side,'chunk',data);}catch(e){if(e.code==='auth')throw e;result=await call(side,'chunk',data);}
        if(!(result.offset>offset && result.offset<=blob.size))throw Error('Drive could not verify the upload.');
        offset=stage.offset=result.offset;
        progress(Math.floor(100*(index+offset/blob.size)/2));
        if(result.receipt)stage.receipt=result.receipt;
      }
      receipts[side]=stage.receipt;
    }
    return receipts;
  }
  return {login,logout,read,upload,catalog:()=>either('catalog'),save:(action,details)=>call('primary',action,details)};
})();
