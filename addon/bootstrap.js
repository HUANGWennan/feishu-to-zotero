/* Import only explicitly selected local batches. No background polling. */
const MENU = 'feishu-to-zotero-import';
let busy = false;
const valid = key => typeof key === 'string' && /^[A-Za-z0-9_-]{12,60}$/.test(key);

async function importBatch(folder, collection) {
  const libraryID = Zotero.Libraries.userLibraryID;
  if (!collection || collection.libraryID !== libraryID || collection.deleted) throw Error('Select a collection in My Library.');
  const path = file => PathUtils.join(folder, file);
  const plan = await IOUtils.readJSON(path('batch.json'));
  const journal = path('completed.json');
  const done = await IOUtils.exists(journal) ? await IOUtils.readJSON(journal) : {};
  const failures = [];
  let imported = 0, skipped = 0;
  for (const row of plan.notes) {
    try {
      if (!valid(row.token) || !row.html.includes('/mindnotes/'+row.token) || row.html.length > 900000)
        throw Error('Invalid source or oversized note');
      if (Object.hasOwn(done,row.token)) {
        const record = done[row.token];
        const old = Zotero.Items.getByLibraryAndKey(libraryID,record.key);
        if (record.status !== 'ok' || !old || old.deleted || !old.isNote() ||
            !old.getNote().includes('/mindnotes/'+row.token) || !old.getCollections().includes(collection.id))
          throw Error('Previous import needs review');
        skipped++;
        continue;
      }
      const files = [];
      for (const [key,type] of Object.entries(row.images)) {
        if (!valid(key) || !['image/png','image/jpeg'].includes(type)) throw Error('Invalid image');
        const file = PathUtils.join(folder,'media',key);
        if ((await IOUtils.stat(file)).size > 16777216) throw Error('Image exceeds 16 MiB');
        files.push({file,key,type});
      }
      const note = new Zotero.Item('note');
      note.libraryID = libraryID;
      note.setCollections([collection.id]);
      note.addTag('飞书迁移');
      note.addTag('大纲编辑');
      note.setNote('<p>Import in progress: '+Zotero.Utilities.htmlSpecialChars(row.title)+'</p>');
      await note.saveTx();
      done[row.token] = {key:note.key,status:'pending'};
      const save = () => IOUtils.writeJSON(journal,done,{tmpPath:journal+'.tmp'});
      await save();
      let html = row.html;
      for (const {file,key,type} of files) {
        const bytes = await IOUtils.read(file);
        const image = await Zotero.Attachments.importEmbeddedImage({
          blob:new Blob([bytes],{type}),parentItemID:note.id
        });
        html = html.replaceAll('data-attachment-key="FEISHU-'+key+'"','data-attachment-key="'+image.key+'"');
      }
      if (html.includes('data-attachment-key="FEISHU-')) throw Error('Unresolved image');
      note.setNote(html);
      await note.saveTx();
      if (!note.getNote().includes('/mindnotes/'+row.token)) throw Error('Missing backlink');
      done[row.token].status = 'ok';
      await save();
      imported++;
    } catch (e) {
      failures.push({index:imported+skipped+failures.length+1,reason:String(e)});
    }
  }
  const report = {imported,skipped,failures};
  await IOUtils.writeJSON(path('report.json'),report);
  return report;
}

function attach(win) {
  const doc = win.document;
  const menu = doc.getElementById('menu_ToolsPopup');
  if (!menu || doc.getElementById(MENU)) return;
  const item = doc.createXULElement('menuitem');
  item.id = MENU;
  item.setAttribute('label','飞书导图导入 / Import Feishu mindnotes');
  item.addEventListener('command', async () => {
    if (busy) return;
    busy = true;
    try {
      const target = win.ZoteroPane.getSelectedCollection();
      if (!target || target.libraryID !== Zotero.Libraries.userLibraryID) throw Error('请先在我的文库中选择分类。');
      const folder = win.prompt('输入自己生成的批次文件夹绝对路径 / Path to a trusted batch folder');
      if (!folder) return;
      const count = (await IOUtils.readJSON(PathUtils.join(folder,'batch.json'))).notes.length;
      if (!win.confirm('Import '+count+' → '+target.name+'? 若启用同步，笔记和附件可能会上传到同步服务。')) return;
      const r = await importBatch(folder,target);
      win.alert('Imported '+r.imported+' · Skipped '+r.skipped+' · Failed '+r.failures.length+' (report.json)');
    } catch (e) { win.alert(String(e)); }
    finally { busy = false; }
  });
  menu.appendChild(item);
}
async function startup() {
  await Zotero.uiReadyPromise;
  for (const win of Zotero.getMainWindows()) attach(win);
}
function onMainWindowLoad({window}) { attach(window); }
function shutdown() {
  for (const win of Zotero.getMainWindows()) win.document.getElementById(MENU)?.remove();
}
function install() {}
function uninstall() {}
