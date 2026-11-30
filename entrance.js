'use strict';
document.querySelector('#open').onclick=async event=>{
  const button=event.currentTarget,status=document.querySelector('#status');
  button.disabled=true;status.textContent='Opening the library…';
  for(const side of ['primary','backup']){
    const url=globalThis.libraryEndpoints[side];
    if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))continue;
    try {
      const response=await fetch(url,{method:'POST',body:JSON.stringify({action:'status'}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
      const answer=await response.json();
      if(!answer.ok || answer.value?.side!==side)continue;
      location.assign(url);return;
    }catch{}
  }
  status.textContent='The library could not be reached. Please try again.';
  button.disabled=false;
};
