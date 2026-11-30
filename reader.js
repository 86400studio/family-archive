'use strict';
const readerAssets = new URL('.',document.currentScript.src);

// Reader content is created from local bytes. No external preview provider is used.
function mountReader(container, record) {
  let disposed=false, pdfTask, paint, resize, revision=0;
  const current = () => !disposed && container.isConnected;
  const ext=suffix(record.filename);
  const status=document.createElement('p');
  status.setAttribute('role','status');
  status.className='reader-status working';
  status.textContent='Opening document…';
  const toolbar=document.createElement('div');
  toolbar.className='reader-tools';
  const sheet=document.createElement('div');
  sheet.className='reader-sheet';
  container.append(toolbar,status,sheet);
  function control(label,action) {
    const element=document.createElement('button');
    element.className='btn';element.type='button';
    element.textContent=label;element.onclick=action;
    toolbar.append(element);
    return element;
  }
  function error(message) {
    if (!current()) return;
    sheet.replaceChildren(); toolbar.replaceChildren();
    status.classList.remove('working');status.hidden=false;status.textContent=message;
  }
  async function openPDF() {
    const base=new URL('./vendor/pdfjs/',readerAssets).href;
    const lib=await import(base+'pdf.min.mjs');
    if (!current()) return;
    lib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.mjs';
    pdfTask=lib.getDocument({url:fileURL(record.blob),cMapUrl:base+'cmaps/',cMapPacked:true,
      standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/',isEvalSupported:false});
    pdfTask.onPassword=()=>{error('This document needs a password. Download the original to open it.');pdfTask.destroy();};
    const pdf=await pdfTask.promise;
    if (!current()) return;
    let number=1,zoomed=false;
    const prev=control('Previous',()=>{number--;draw();});
    const counter=document.createElement('span');counter.setAttribute('aria-live','polite');toolbar.append(counter);
    const next=control('Next',()=>{number++;draw();});
    const zoom=control('Zoom in',()=>{zoomed=!zoomed;draw();});
    prev.hidden=next.hidden=pdf.numPages===1;
    async function draw() {
      const version=++revision;
      paint?.cancel();
      prev.disabled=next.disabled=zoom.disabled=true;
      status.classList.add('working');status.hidden=false;status.textContent='Opening page '+number+'…';
      counter.textContent='Page '+number+' of '+pdf.numPages;
      zoom.textContent=zoomed?'Fit width':'Zoom in';
      try {
        const page=await pdf.getPage(number);
        if (!current() || version!==revision) return;
        const original=page.getViewport({scale:1});
        const width=Math.max(100,sheet.clientWidth-2)*(zoomed?1.8:1);
        const viewport=page.getViewport({scale:width/original.width});
        const ratio=Math.min(window.devicePixelRatio||1,2,Math.sqrt(8000000/(viewport.width*viewport.height)));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.floor(viewport.width*ratio));canvas.height=Math.max(1,Math.floor(viewport.height*ratio));
        canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
        canvas.setAttribute('role','img');canvas.setAttribute('aria-label',record.title+', page '+number);
        paint=page.render({canvas,viewport,transform:[ratio,0,0,ratio,0,0]});
        await paint.promise;
        if (!current() || version!==revision) return;
        sheet.replaceChildren(canvas);sheet.scrollTo(0,0);status.hidden=true;
        prev.disabled=number<=1;next.disabled=number>=pdf.numPages;zoom.disabled=false;
        const text=await page.getTextContent();
        if (current() && version===revision && text.items.length) {
          const description=document.createElement('p');description.className='reader-transcript';
          description.textContent=text.items.map(i=>i.str).join(' ');sheet.append(description);
        }
      } catch(e) {if (version===revision && current() && e.name!=='RenderingCancelledException') error('This page could not be displayed. Download the original to read it.');}
    }
    let lastWidth=sheet.clientWidth;
    resize=new ResizeObserver(()=>{if (sheet.clientWidth!==lastWidth){lastWidth=sheet.clientWidth;draw();}});
    resize.observe(sheet);
    await draw();
  }
  async function openText() {
    let text;
    if(ext==='docx') {
      const {unzipSync,strFromU8}=await import(new URL('vendor/fflate/browser.js',readerAssets).href);
      const parts=unzipSync(new Uint8Array(await record.blob.arrayBuffer()),{filter:file=>file.name==='word/document.xml' && file.originalSize<32000000});
      if(!parts['word/document.xml']) throw Error('Missing document text');
      const xml=new DOMParser().parseFromString(strFromU8(parts['word/document.xml']),'application/xml');
      if(xml.querySelector('parsererror')) throw Error('Invalid document');
      text=Array.from(xml.getElementsByTagNameNS('*','p'),p=>Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join('')).join('\n\n');
      if(!text.trim())throw Error('No document text');
    } else text=await record.blob.text();
    if (!current()) return;
    const article=document.createElement('pre');article.textContent=text;sheet.append(article);
    status.classList.remove('working');
    if(ext==='docx')status.textContent='Text preview · Download for the original layout.';
    else status.hidden=true;
  }
  async function open() {
    if(ext==='pdf')await openPDF();
    else if(['txt','md','docx'].includes(ext))await openText();
    else if(['jpeg','jpg','png'].includes(ext)){
      const img=document.createElement('img');img.alt=record.title;img.src=fileURL(record.blob);
      await img.decode();
      if(current()){sheet.append(img);status.hidden=true;}
    } else error('Download the original to open this document.');
  }
  open().catch(()=>{if(!pdfTask?.destroyed)error('This preview is unavailable. Download the original to open it.');});
  return ()=>{disposed=true;revision++;resize?.disconnect();paint?.cancel();pdfTask?.destroy().catch(()=>{});};
}
