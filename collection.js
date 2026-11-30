'use strict';
const naturalOrder = new Intl.Collator('en', {numeric:true, sensitivity:'base'});
function compareEntries(a,b) {
  return (a.number??Infinity)-(b.number??Infinity) || naturalOrder.compare(a.title??a.name,b.title??b.name);
}

function downloadName(title, filename, names) {
  const ext=filename.match(/\.[^.]+$/)?.[0] || '';
  let stem=title.trim() || filename.slice(0,ext ? -ext.length : undefined);
  const label=names.join(' & ');
  if (label && !stem.toLowerCase().endsWith((' - '+label).toLowerCase()) && stem.toLowerCase()!==label.toLowerCase()) {
    stem+=' - '+label;
  }
  return stem.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/[. ]+$/,'')+ext;
}
