const start = startup;
startup = async function(...args) {
  const path = name => PathUtils.join(PathUtils.profileDir,name);
  try {
    await start(...args);
    if (!Zotero.getMainWindow().document.getElementById(MENU)) throw Error('No menu');
    const c = new Zotero.Collection();
    c.libraryID = Zotero.Libraries.userLibraryID;
    c.name = 'Demo';
    await c.saveTx();
    const first = await importBatch(path('batch'),c);
    const next = await importBatch(path('batch'),c);
    if (first.imported !== 2 || next.skipped !== 2) throw Error(JSON.stringify([first,next]));
    const done = await IOUtils.readJSON(PathUtils.join(path('batch'),'completed.json'));
    for (const {key} of Object.values(done)) {
      const n = Zotero.Items.getByLibraryAndKey(c.libraryID,key);
      const html = n.getNote();
      const image = html.match(/data-attachment-key="([A-Z0-9]+)"/)?.[1];
      if (!image || Zotero.Items.getByLibraryAndKey(c.libraryID,image)?.parentID !== n.id ||
          !html.includes('<h6') || !html.includes('$$x^2$$') || !n.hasTag('大纲编辑')) throw Error('Incomplete note');
    }
    await IOUtils.writeUTF8(path('result.txt'),'ok '+Zotero.version+' '+JSON.stringify([first,next]));
  } catch(e) { await IOUtils.writeUTF8(path('result.txt'),'error '+e.message+' '+e.stack); }
};
