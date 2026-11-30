'use strict';
const button=document.querySelector('#open'),status=document.querySelector('#status');
async function openSignIn(){
  if(button.disabled)return;
  status.classList.add('working');
  button.hidden=true;
  button.disabled=true;status.textContent='Opening the library…';
  for(const side of ['primary','backup']){
    if(side==='backup')status.textContent='Connecting to the backup library…';
    const url=globalThis.libraryEndpoints[side];
    if(!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url))continue;
    try {
      const response=await fetch(url,{method:'POST',body:JSON.stringify({action:'status'}),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
      const answer=await response.json();
      if(!answer.ok || answer.value?.side!==side)continue;
      location.replace(url);return;
    }catch{}
  }
  status.classList.remove('working');
  status.textContent='The library could not be reached. Please try again.';
  button.disabled=false;button.hidden=false;
}
button.onclick=openSignIn;
openSignIn();
