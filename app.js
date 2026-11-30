'use strict';

let people=[], topics=[], destinations=[], disposeReader=null;
const icons = {
  portrait:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  family:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m0-15a3 3 0 0 1 0 6m2 3c3 0 4 2 4 5"/>',
  card:'<rect x="2" y="4" width="20" height="16" rx="3"/><circle cx="8" cy="10" r="2"/><path d="M5 16c1-3 5-3 6 0m3-7h5m-5 4h4"/>',
  house:'<path d="m2 11 10-8 10 8M5 10v11h14V10m-10 11v-7h6v7"/>',
  file:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',down:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  chevron:'<path d="m9 5 7 7-7 7"/>'
};
const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+icons[name]+'</svg>';
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const dialogBody = document.querySelector('#dialog-body');
let role = 'out', personalSection=null;
let previewOrigin = null;
let records = [], photos = [], toastTimer;
const urls = new Map();
const DAY = 86400000;
const suffix = name => name.toLowerCase().split('.').pop();
const mimes = {pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',txt:'text/plain',md:'text/markdown',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
const accepted = Object.keys(mimes).map(ext=>'.'+ext).join(',');
const libraryLink = '<a class="back" href="#library">‹ Library</a>';
const destination = id => destinations.find(p=>p.id===id);
const countLabel = n => n+' document'+(n===1?'':'s');
const family={id:'family',name:'Family members',icon:'family'};
const fileFor=row=>row.target?records.find(r=>r.id===row.target):row;
const activeFor=id=>records.filter(r=>!r.removed && r.places.includes(id) && fileFor(r) && !fileFor(r).removed);
function trail(id){const path=[];for(let p=destination(id);p;p=destination(p.parent))path.unshift(p);return path;}
function pathName(id){return trail(id).map(p=>p.name).join(' / ');}
const button = (label,action,id='',cls='') => '<button type="button" class="btn '+cls+'" data-action="'+action+'" data-id="'+escapeHtml(id)+'">'+label+'</button>';
function notify(message) {
  const status = document.querySelector('#notice');
  status.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>status.textContent='',4500);
}
function fileURL(blob) {
  if (!urls.has(blob)) urls.set(blob,URL.createObjectURL(blob));
  return urls.get(blob);
}
function disposeURLs() {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  urls.clear();
}
async function reload() {
  const snapshot=await Archive.catalog();
  if(role==='out')return;
  personalSection=snapshot.scope||null;
  destinations=snapshot.folders;
  people=destinations.filter(p=>p.parent==='family').sort(compareEntries);
  topics=destinations.filter(p=>p.id!=='family' && !p.parent).sort(compareEntries);
  records=snapshot.records.sort(compareEntries);photos=snapshot.photos;
}
function avatar(person) {
  const saved=photos.find(p=>p.id===person.id);
  if(!saved && role==='member')return '<span class="hint">No passport photo yet</span>';
  if(!saved)return button('<span class="placeholder-photo" aria-hidden="true">'+icon('portrait')+'</span> Upload passport photo','photo',person.id,'missing-photo');
  return button('<img class="portrait" data-photo="'+person.id+'" alt=""> Download passport photo','download-photo',person.id,'avatar');
}
async function loadPortrait(img) {
  const p=photos.find(p=>p.id===img.dataset.photo);
  try {const blob=await Archive.read(p,'photos');if(img.isConnected)img.src=fileURL(blob);}
  catch {if(img.isConnected)img.remove();}
}
// Keep feedback inside the active form, including when it is in a modal dialog.
const formStatus='<p class="work-status" role="status" aria-live="polite"></p>';
async function runForm(form,message,operation) {
  if(form.dataset.working)return;
  const status=form.querySelector('.work-status');
  const error=form.querySelector('.error');
  const controls=Array.from(form.elements).filter(control=>!control.disabled);
  const report=text=>{if(status.textContent!==text)status.textContent=text;};
  form.dataset.working='true';
  controls.forEach(control=>control.disabled=true);
  error.textContent='';
  report(message);
  try {await operation(report);}
  catch(e) {
    const field=form.isConnected?error:main.querySelector('#login .error');
    if(field)field.textContent=e.message||'Something went wrong. Please try again.';
  } finally {
    report('');
    controls.forEach(control=>control.disabled=false);
    delete form.dataset.working;
  }
}
async function refreshAfterSave(report,finish) {
  report('Updating the library…');
  try {await reload();}
  catch(e) {
    show('Change saved',submitForm('Refresh library','<p>Your change was saved. Refresh the list to see it.</p>'));
    const retryForm=dialogBody.querySelector('form');
    retryForm.onsubmit=event=>{
      event.preventDefault();
      runForm(retryForm,'Updating the library…',retry=>refreshAfterSave(retry,finish));
    };
    return;
  }
  dialog.close();
  await finish();
}
async function write(store,next,expected,report) {
  const table=store==='photos'?'photos':'records';
  const old=records.find(r=>r.id===next.id);
  const mode=next.removed?'remove':table==='records' && old?.removed?'restore':'save';
  const details={table,id:next.id,title:next.title,places:next.places,expected,mode,operation:crypto.randomUUID()};
  if(next.blob){
    report('Preparing file…');
    details.receipts=await Archive.upload(next.blob,next.filename,percent=>report('Saving both copies · '+percent+'%'));
    report('Finishing your upload…');
  }
  await Archive.save('item',details);
}
function symbol(name) { return '<span class="symbol">'+icon(name)+'</span>'; }
function disclosure(item, expanded, content, nested = false) {
  const heading = nested ? 'h3' : 'h2';
  if(item.locked)return '<section class="branch '+(nested?'member':'category')+'"><'+heading+'><button type="button" class="disclosure locked" disabled><span class="section-name">'+escapeHtml((item.number?item.number+'. ':'')+item.name)+'</span><span class="count">Locked</span></button></'+heading+'></section>';
  const detail = item.detail ? '<span class="detail">' + escapeHtml(item.detail) + '</span>' : '';
  const children=destinations.filter(p=>p.parent===item.id);
  const files=activeFor(item.id).length;
  const count=item.id==='family'?people.length+' members':children.length?(children.length+files)+' items':countLabel(files);
  return `<section class="branch ${nested ? 'member' : 'category'}">
    <${heading}><button type="button" id="toggle-${item.id}" class="disclosure" data-action="expand" data-id="${item.id}"
      aria-expanded="${expanded}" aria-controls="panel-${item.id}">
      ${nested ? '' : symbol(item.icon)}
      <span class="section-name">${item.number ? item.number+'. ' : ''}${escapeHtml(item.name)}${detail}</span><span class="count">${count}</span>${icon('chevron')}
    </button></${heading}>
    <div id="panel-${item.id}" aria-labelledby="toggle-${item.id}" ${expanded ? '' : 'hidden'}>${content}</div></section>`;
}
function branchRows(place,selectedPath) {
  const items=activeFor(place.id);
  const children=destinations.filter(p=>p.parent===place.id);
  const isPerson=people.some(p=>p.id===place.id);
  const hasPhoto=place.photo || photos.some(p=>p.id===place.id);
  const photo=isPerson?'<div class="profile">'+avatar(place)+(role==='owner' && hasPhoto?button('Change photo','photo',place.id):'')+'</div>':'';
  const rows=[
    ...children.map(p=>({item:p,folder:true})),
    ...items.map(r=>({item:r,folder:false}))
  ].sort((a,b)=>compareEntries(a.item,b.item));
  const contents=rows.map(({item,folder})=>{
    if(!folder)return docRow(item,place.id);
    const open=selectedPath.has(item.id);
    return disclosure(item,open,open?branchRows(item,selectedPath):'',true);
  }).join('');
  const add=role==='owner'?'<div class="folder-tools">'+(place.id==='family'?'':button(icon('plus')+' Add document','add',place.id,'primary'))+button('New folder','new-folder',place.id)+(place.id==='family'?'':button('Manage folder','manage-folder',place.id))+'</div>':'';
  return '<div class="folder-body">'+photo+(contents||'<p class="empty">No documents here yet.</p>')+add+'</div>';
}
function home(selected) {
  const selectedPath=new Set(trail(selected).map(p=>p.id));
  if(selected==='family'||[...selectedPath].some(id=>people.some(p=>p.id===id)))selectedPath.add('family');
  return '<div class="intro"><h1>Document library</h1><p>'+(role==='member'?'Your documents are in your family section. Other sections are locked.':'Choose a family member or topic to see their documents.')+'</p></div>'+(role==='master'?button('Enter uploader view','enter-uploader','','primary'):'')+'<div class="accordion">'+
    [family,...topics].map(p=>{
      const open=selectedPath.has(p.id);
      return disclosure({...p,number:undefined},open,open?branchRows(p,selectedPath):'');
    }).join('')+'</div>'+(role==='owner'?button('New top-level folder','new-folder','','add'):'');
}
function fileName(r,placeId) {
  const person=people.find(p=>p.id===placeId || p.id===destination(placeId)?.personId);
  const owners=people.filter(p=>(r.owners||r.places).includes(p.id));
  return downloadName(r.title,r.filename,person?[person.name]:owners.map(p=>p.name));
}
function download(r,placeId){
  return '<button class="btn" type="button" data-action="download" data-id="'+r.id+'" data-place="'+placeId+'">'+icon('down')+'Download</button>';
}
async function saveFile(b,photo){
  const row=(photo?photos:records).find(r=>r.id===b.dataset.id);
  const name=photo?downloadName('Passport photo',row.filename,[destination(row.id).name]):fileName(row,b.dataset.place);
  if(b.disabled)return;
  b.disabled=true;
  let status=b.nextElementSibling;
  if(!status?.classList.contains('download-status')){
    status=document.createElement('span');
    status.className='download-status';
    status.setAttribute('role','status');
    b.after(status);
  }
  status.classList.add('working');
  status.textContent='Preparing download…';
  try{
    const blob=await Archive.read(row,photo?'photos':'records',percent=>{
      status.textContent=percent===100?'Checking file…':'Preparing download · '+percent+'%';
    });
    if(!b.isConnected || role==='out')return;
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    status.textContent='Download started.';
    setTimeout(()=>{if(status.textContent==='Download started.')status.remove();},4500);
  }catch(e){status.textContent=e.message||'Download failed. Please try again.';}
  finally{status.classList.remove('working');b.disabled=false;}
}
function folderForm(action,id) {
  const folder=destination(id);
  if(action==='manage-folder'){
    show(folder.name,'<div class="tools">'+button('Rename folder','rename-folder',id)+button('Remove empty folder','remove-folder',id,'danger')+button('Close','close')+'</div>');return;
  }
  const create=action==='new-folder', remove=action==='remove-folder';
  const title=create?'New folder':remove?'Remove empty folder':'Rename folder';
  const fields=remove?'<p>Remove '+escapeHtml(folder.name)+' from the library?</p>':'<label>Folder name<input name="name" maxlength="150" required value="'+escapeHtml(create?'':folder.name)+'"></label>';
  show(title,submitForm(remove?'Remove folder':'Save folder',fields,remove));
  const form=dialogBody.querySelector('form');
  form.onsubmit=async event=>{
    event.preventDefault();
    await runForm(form,remove?'Removing folder…':'Saving folder…',async report=>{
      const next=create?crypto.randomUUID():id;
      await Archive.save('folder',{mode:create?'create':remove?'remove':'rename',id:next,parent:create?id:undefined,name:form.elements.name?.value,expected:create?0:folder.version,operation:crypto.randomUUID()});
      await refreshAfterSave(report,async ()=>{
        const selected=remove?folder.parent:next;
        history.replaceState(null,'',selected?'#collection/'+selected:'#library');
        await render();notify(remove?'Folder removed.':'Folder saved.');
      });
    });
  };
}
function linkedPlace(row,place) {
  if(row.target)return fileFor(row)?.places[0];
  if(people.some(p=>p.id===place))return row.places.find(id=>topics.some(t=>t.id===id));
}
function docRow(row,place) {
  const r=fileFor(row);
  const title=(row.number?row.number+'. ':'')+escapeHtml(row.title);
  let actions;
  if(r.pending)actions=role==='member'?'':button('Upload','fill',r.id,'primary');
  else {
    actions='<a class="btn primary" href="#view/'+place+'/'+row.id+'">Open</a>'+download(r,place);
    if(role==='owner')actions+=button('Manage','manage',r.id);
  }
  return '<article class="record">'+symbol('file')+'<div class="data"><strong>'+title+'</strong>'+
    (r.pending?'<small>In progress</small>':'')+'</div><div class="commands">'+actions+'</div></article>';
}
function removedView() {
  const items=records.filter(r=>r.removed && Date.now()-r.removed<30*DAY);
  return libraryLink+'<div class="heading"><div><h1>Recently removed</h1><p class="sub">Restore documents for up to 30 days.</p></div></div><div class="list">'+(items.map(r=>'<article class="record">'+symbol('file')+'<div class="data"><strong>'+escapeHtml(r.title)+'</strong><p class="meta">'+r.places.map(id=>escapeHtml(destination(id).name)).join(' · ')+'</p></div>'+button('Restore','restore',r.id)+'</article>').join('')||'<p class="empty">No recently removed documents.</p>')+'</div>';
}
function signIn() {
  return '<div class="heading"><h1>Open your library</h1></div><section class="panel"><p>Enter your password to see your documents.</p><form id="login"><label>Password<input name="key" type="password" required autocomplete="off"></label>'+formStatus+'<p class="error" role="alert"></p><button class="btn primary">Sign in</button></form></section>';
}
async function render(focus=false) {
  if(disposeReader){disposeReader();disposeReader=null;}
  const [page,placeId,docId]=location.hash.slice(1).split('/');
  const place=destination(placeId);
  const row=activeFor(placeId).find(d=>d.id===docId);
  const r=row && !fileFor(row).pending && fileFor(row);
  document.querySelector('#trash-nav').hidden=role!=='owner';
  document.querySelector('#access').hidden=role==='out';
  disposeURLs();

  if(role==='out') main.innerHTML=signIn();
  else if(page==='removed' && role==='owner') main.innerHTML=removedView();
  else if(!page || page==='library' || (page==='collection' && ((place && !place.locked) || placeId==='family')) || (page==='view' && r)) {
    main.innerHTML=home(placeId);
  } else main.innerHTML=libraryLink+'<p class="empty">This view is unavailable. Return to the library to find a document.</p>';
  if(page==='view' && r && role!=='out') {
    const linked=linkedPlace(row,placeId);
    show(r.title,(linked?'<p class="file-location">Filed under '+escapeHtml(pathName(linked))+'</p>':'')+'<div class="reader-bar">'+button('Close','close-preview')+download(r,placeId)+'</div><div class="viewer"></div>');
    const viewer=dialogBody.querySelector('.viewer');
    const status=document.createElement('p');
    status.className='reader-status working';
    status.setAttribute('role','status');
    viewer.append(status);status.textContent='Opening document…';
    Archive.read(r,'records',percent=>{
      status.textContent=percent===100?'Checking file…':'Opening document · '+percent+'%';
    }).then(blob=>{
      if(!viewer.isConnected || !dialog.open || role==='out')return;
      viewer.replaceChildren();disposeReader=mountReader(viewer,{...r,blob});
    }).catch(e=>{if(viewer.isConnected){status.classList.remove('working');status.textContent=e.message;}});
  } else if(focus) main.focus({preventScroll:true});
  main.querySelectorAll('img[data-photo]').forEach(loadPortrait);
  document.title=(main.querySelector('h1')?.textContent||'Library')+' · Family Archive';
}
function show(title,body) {
  dialogBody.innerHTML='<h2 id="dialog-title">'+escapeHtml(title)+'</h2>'+body;
  if(!dialog.open)dialog.showModal();
}
const cancel = button('Cancel','close');
function submitForm(label,fields,danger=false) {
  return '<form id="edit-form">'+fields+formStatus+'<p class="error" role="alert"></p><div class="commands"><button class="btn '+(danger?'danger':'primary')+'" type="submit">'+label+'</button>'+cancel+'</div></form>';
}
function placements(selected) {
  const choices=destinations.filter(p=>p.id!=='family').map(p=>'<label><input type="checkbox" name="places" value="'+p.id+'" '+(selected.includes(p.id)?'checked':'')+'>'+escapeHtml(pathName(p.id))+'</label>').join('');
  return '<p>Folder: '+selected.map(id=>escapeHtml(pathName(id))).join(', ')+'</p><details><summary>Change folders</summary><fieldset><legend>Show under</legend>'+choices+'</fieldset></details>';
}
function fileField(extensions,label='Choose file') {
  return '<label>'+label+'<input type="file" name="file" accept="'+extensions+'" required></label>';
}
function titleField(value) {
  return '<label>Document title<input name="title" maxlength="150" value="'+escapeHtml(value)+'" required></label>';
}
function uploaderForm(action,id) {
  if(role!=='owner')return;
  const record=records.find(r=>r.id===id);
  if(action==='manage' && record && !record.removed) {
    const shared=record.places.length>1 || records.some(row=>row.target===record.id && !row.removed);
    const scope=shared?'<p>Changes apply everywhere this document appears.</p>':'';
    show(record.title,'<p>'+escapeHtml(record.filename)+'</p>'+scope+'<div class="tools">'+button('Replace file','replace',id)+button('Edit details','edit',id)+button('Remove document','remove',id,'danger')+button('Close','close')+'</div>');return;
  }
  const person=people.find(p=>p.id===id);
  const kinds={
    add:['Add document','Save document'],
    edit:['Edit details','Save changes'],
    replace:['Replace file','Save replacement'],
    remove:['Remove document?','Remove from library'],
    restore:['Restore document?','Restore'],
    fill:['Upload document','Save document'],
    photo:['Upload passport photo','Save photo']
  };
  if(!kinds[action])return;
  const adding=action==='add', photo=action==='photo';
  if((adding && !destination(id)) || (photo && !person) || (!adding && !photo && !record))return;
  const oldPhoto=photos.find(p=>p.id===id);
  let fields='';
  if(adding)fields=fileField(accepted)+titleField('')+placements([id]);
  if(action==='fill')fields='<p>'+escapeHtml(record.title)+'</p>'+fileField(accepted);
  if(action==='edit')fields=titleField(record.title)+placements(record.places);
  if(action==='replace')fields='<p>Replace the file for <strong>'+escapeHtml(record.title)+'</strong> everywhere it appears.</p>'+fileField(accepted,'New file');
  if(action==='remove'||action==='restore')fields='<p><strong>'+escapeHtml(record.title)+'</strong> '+(action==='remove'?'will be removed from every folder where it appears, including':'will appear again under')+' '+record.places.map(p=>escapeHtml(destination(p).name)).join(', ')+'.</p>';
  if(photo)fields='<p>Choose a passport-size JPEG or PNG for '+escapeHtml(person.name)+'. The icon uses a cropped thumbnail. Downloading keeps the original photo.</p>'+fileField('.jpg,.jpeg,.png','Choose passport photo');
  show(kinds[action][0],submitForm(kinds[action][1],fields,action==='remove'));
  const form=dialogBody.querySelector('form');
  if(adding)form.elements.file.onchange=()=>{
    if(!form.elements.title.value.trim())form.elements.title.value=(form.elements.file.files[0]?.name||'').replace(/\.[^.]+$/,'').slice(0,150);
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(form.dataset.working||role!=='owner')return;
    const data=new FormData(form);
    const message=action==='restore'?'Restoring document…':action==='remove'?'Removing document…':'Saving changes…';
    await runForm(form,message,async report=>{
      const file=data.get('file');
      let blob;
      if(file) {
        const ext=suffix(file.name);
        if(!Object.hasOwn(mimes,ext)||!file.size||(photo&&!['jpg','jpeg','png'].includes(ext)))throw new Error('Choose a supported, nonempty file.');
        blob=file.slice(0,file.size,mimes[ext]);
        if(photo) {
          const image=await createImageBitmap(blob).catch(()=>{throw new Error('This picture cannot be opened. Choose another JPEG or PNG.');});
          image.close();
        }
      }
      if(photo)await write('photos',{id,filename:file.name,blob},oldPhoto?.version||0,report);
      else {
        const next=adding?{id:crypto.randomUUID()}:{...record};
        if(adding||action==='edit') {
          next.title=data.get('title').trim();
          next.places=data.getAll('places');
          if(!next.title||!next.places.length)throw new Error('Enter a title and choose at least one person or topic.');
        }
        if(file){next.filename=file.name;next.blob=blob;delete next.pending;}
        if(action==='remove')next.removed=Date.now();
        if(action==='restore')delete next.removed;
        await write('documents',next,adding?0:record.version,report);
      }
      await refreshAfterSave(report,async ()=>{
        await render();notify(photo?'Photo saved.':action==='remove'?'Document moved to Recently removed.':action==='restore'?'Document restored.':'Document saved.');
      });
    });
  };
}
function signOut(){
  Archive.logout();role='out';personalSection=null;records=[];photos=[];topics=[];people=[];destinations=[];previewOrigin=null;
  if(dialog.open)dialog.close();dialogBody.replaceChildren();history.replaceState(null,'','#library');render(true);
}
document.querySelector('#access').onclick=signOut;
window.addEventListener('archive-expired',signOut);
async function signInWith(form,owner,report){
  const key=form.elements.key.value;form.elements.key.value='';
  role=await Archive.login(key,owner);
  report('Loading your documents…');
  try{await reload();}catch(e){signOut();throw e;}
  if(role==='member' && personalSection)history.replaceState(null,'','#collection/'+personalSection);
  await render(true);
}
function closePreview() {
  if(previewOrigin) { history.back(); return; }
  const placeId=location.hash.split('/')[1];
  history.replaceState(null,'','#collection/'+placeId);
  dialog.close();
  render().then(()=>document.getElementById('toggle-'+placeId)?.focus());
}
dialog.addEventListener('cancel',e=>{
  if(dialogBody.querySelector('form[data-working]')){e.preventDefault();return;}
  if(dialogBody.querySelector('.viewer')) {e.preventDefault();closePreview();}
});
document.addEventListener('click',e=>{
  const opener=e.target.closest('a[href^="#view/"]');
  if(opener && !e.ctrlKey && !e.metaKey && !e.shiftKey) previewOrigin={href:opener.getAttribute('href'),y:window.scrollY};
  const b=e.target.closest('button[data-action]');
  if(!b)return;
  const {action,id}=b.dataset;
  if(action==='download'||action==='download-photo'){saveFile(b,action==='download-photo');return;}
  if(action.endsWith('-folder') && role==='owner'){folderForm(action,id);return;}
  if(action==='expand'){
    const closed=b.getAttribute('aria-expanded')==='false';
    const next=closed?id:(destination(id)?.parent||'');
    history.replaceState(null,'',next?'#collection/'+next:'#library');
    render().then(()=>{
      const toggle=document.getElementById('toggle-'+id);
      toggle?.focus({preventScroll:true});
      toggle?.scrollIntoView({block:'nearest'});
    });
    return;
  }
  if(action==='close-preview'){closePreview();return;}
  if(action==='close'){dialog.close();return;}
  if(role==='master' && ['enter-uploader','fill','photo'].includes(action)){
    const label=action==='photo'?destination(id)?.name:records.find(r=>r.id===id)?.title;
    show('Uploader access',submitForm('Continue','<p>'+escapeHtml(label||'Re-enter the password you used to sign in.')+'</p><label>Master password<input name="key" type="password" required autocomplete="off"></label>'));
    const form=dialogBody.querySelector('form');
    form.onsubmit=async event=>{
      event.preventDefault();
      await runForm(form,'Checking master password…',async report=>{
        await signInWith(form,true,report);
        if(action==='enter-uploader'){dialog.close();notify('Uploader view is open.');}else uploaderForm(action,id);
      });
    };
    return;
  }
  uploaderForm(action,id);
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='login')return;
  e.preventDefault();
  const form=e.target;
  await runForm(form,'Signing in…',report=>signInWith(form,false,report));
});
document.querySelector('.skip').addEventListener('click',event=>{event.preventDefault();main.focus();});
window.addEventListener('hashchange',async event=>{
  const leavingPreview=new URL(event.oldURL).hash.startsWith('#view/');
  if(dialog.open)dialog.close();
  await render(true);
  if(leavingPreview && previewOrigin){
    const previous=previewOrigin;
    previewOrigin=null;
    const opener=[...main.querySelectorAll('a')].find(a=>a.getAttribute('href')===previous.href);
    opener?.focus({preventScroll:true});
    window.scrollTo(0,previous.y);
  } else if(!dialog.open) window.scrollTo(0,0);
});
render();
