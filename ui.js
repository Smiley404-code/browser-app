/* Smiley Browser UI - roles: top, bottom, sheet */
(function(){
"use strict";
var app = document.getElementById('app');
var ROLE = window.__ROLE || new URLSearchParams(location.search).get('role') ||
  (location.hash ? location.hash.slice(1) : '') || 'top';
var S = null;          // state from Android.getState()
var DLS = [];          // downloads
var page = 'tabs';     // sheet page
var pageArg = null;
var hasNative = (typeof Android !== 'undefined');

function cmd(o){ if(hasNative) Android.cmd(JSON.stringify(o)); }
function jparse(s, d){ try { return JSON.parse(s); } catch(e){ return d; } }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, function(c){
  return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function el(html){ var d=document.createElement('div'); d.innerHTML=html.trim(); return d.firstChild; }
function fmtBytes(n){ if(n==null||n<0) return '?';
  if(n<1024) return n+' B'; if(n<1048576) return (n/1024).toFixed(1)+' KB';
  if(n<1073741824) return (n/1048576).toFixed(1)+' MB'; return (n/1073741824).toFixed(2)+' GB'; }
function fmtTime(ts){ var d=new Date(ts); return d.toLocaleDateString()+' '+d.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); }
function host(u){ try { return new URL(u).hostname; } catch(e){ return u||''; } }

function refreshState(){ if(hasNative) S = jparse(Android.getState(), S); applyTheme(); }
var OTA = {status:'idle'};
function refreshOta(){ if(hasNative) OTA = jparse(Android.getOta(), OTA); }
function refreshDls(){ if(hasNative) DLS = jparse(Android.getDownloads(), []); }
function applyTheme(){
  var theme = (S && S.settings && S.settings.theme) || 'dark';
  document.body.classList.toggle('light', theme === 'light');
}

function showErr(msg){
  var e = document.getElementById('uierr');
  if(!e){
    e = document.createElement('div');
    e.id = 'uierr';
    e.style.cssText = 'background:#5c1622;color:#ffd7dc;font-size:10px;padding:2px 8px;font-family:monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    document.body.appendChild(e);
  }
  e.textContent = 'UI error: ' + msg;
}
window.onerror = function(msg, src, line){ showErr(msg + ' (line ' + line + ')'); return false; };

var UI = window.UI = {
  event: function(e){
    if(!e || !e.t) return;
    if(e.t === 'state'){ refreshState(); render(); }
    else if(e.t === 'dl'){ refreshDls(); if(ROLE==='sheet' && page==='downloads') render(); }
    else if(e.t === 'ota'){ refreshOta(); if(ROLE==='sheet' && (page==='update'||page==='menu'||page==='settings')) render(); if(ROLE==='top') render(); }
    else if(e.t === 'progress'){ if(ROLE==='top') setProgress(e.p); }
    else if(e.t === 'picked'){ onPicked(e); }
    else if(e.t === 'dlprompt'){ dlPromptData = e; page='dlprompt'; render(); }
    else if(e.t === 'folderpick'){ fpData = e; page='folderpick'; render(); }
  },
  go: function(p){ page = p; pageArg=null; refreshState(); refreshDls(); refreshOta(); render(); },
  reloadPage: function(){ refreshState(); render(); }
};

/* ==================== TOP BAR ==================== */
var suggTimer = null;

function renderTop(){
  var t = activeTab();
  var wasFocused = document.activeElement && document.activeElement.id === 'addrinput';
  var wasVal = wasFocused ? document.activeElement.value : null;
  app.innerHTML = '';
  var bar = el('<div class="topbar"></div>');

  var tc = el('<button class="tabcount">'+allTabs().length+'</button>');
  tc.onclick = function(){ cmd({a:'sheet', page:'tabs'}); };
  bar.appendChild(tc);

  var wrap = el('<div class="addrwrap"></div>');
  var addr = el('<div class="addr"></div>');
  var url = t ? (t.url||'') : '';
  if(url.indexOf('about:')===0 || url.indexOf('data:')===0) url = '';
  var secure = url.indexOf('https://') === 0;
  var lock = el('<span class="lock">'+(url ? (secure ? '🔒' : '⚠️') : '🔍')+'</span>');
  addr.appendChild(lock);
  var inp = document.createElement('input');
  inp.id = 'addrinput';
  inp.placeholder = 'Search or type address';
  inp.value = wasFocused ? wasVal : url;
  inp.setAttribute('autocomplete','off'); inp.setAttribute('autocorrect','off');
  inp.setAttribute('autocapitalize','none'); inp.setAttribute('spellcheck','false');
  var esel = document.createElement('select');
  esel.className = 'esel';
  var curEng = (S && S.settings && S.settings.searchEngine) || 'google';
  [['google','Google'],['duckduckgo','DuckDuckGo'],['firefox','Firefox'],['bing','Bing']].forEach(function(o){
    var op = document.createElement('option'); op.value=o[0]; op.textContent=o[1];
    if(o[0]===curEng) op.selected = true; esel.appendChild(op);
  });
  esel.onchange = function(){ cmd({a:'set', k:'searchEngine', v:esel.value}); };
  addr.appendChild(esel);
  addr.appendChild(inp);
  if(t && t.incognito) addr.appendChild(el('<span class="inc">🕶</span>'));
  var prog = el('<div class="prog"><div id="progf"></div></div>');
  wrap.appendChild(addr); wrap.appendChild(prog);

  var sugg = el('<div class="sugg" style="display:none"></div>');
  wrap.appendChild(sugg);
  bar.appendChild(wrap);

  inp.addEventListener('focus', function(){ cmd({a:'tb.expand', on:true}); inp.select(); showSugg(inp, sugg); });
  inp.addEventListener('input', function(){
    clearTimeout(suggTimer);
    suggTimer = setTimeout(function(){ showSugg(inp, sugg); }, 180);
  });
  function doGo(){
    sugg.style.display='none'; cmd({a:'tb.expand', on:false}); inp.blur();
    cmd({a:'nav', id:-1, url:inp.value});
  }
  inp.setAttribute('enterkeyhint','search');
  inp.addEventListener('keydown', function(ev){
    if(ev.key === 'Enter' || ev.keyCode === 13){ ev.preventDefault(); doGo(); }
  });
  inp.addEventListener('keyup', function(ev){ if(ev.keyCode === 13 && ev.key !== 'Enter'){ doGo(); } });
  inp.addEventListener('blur', function(){
    setTimeout(function(){ sugg.style.display='none'; cmd({a:'tb.expand', on:false});
      var t2 = activeTab(); if(t2 && inp.value !== t2.url) inp.value = t2.url||''; }, 220);
  });

  var mb = el('<button class="menubtn">⋮</button>');
  mb.onclick = function(){ cmd({a:'sheet', page:'menu'}); };
  bar.appendChild(mb);
  app.appendChild(bar);
  if(wasFocused){ inp.focus(); }
}

function showSugg(inp, sugg){
  var q = inp.value.trim();
  var items = [];
  if(q.length >= 2 && hasNative) items = jparse(Android.autocomplete(q), []);
  sugg.innerHTML = '';
  if(q.length > 0){
    var go = el('<div class="s"><span class="t">🔍 Search for “'+esc(q)+'”</span></div>');
    go.onclick = function(){ sugg.style.display='none'; cmd({a:'nav', id:-1, url:q}); };
    sugg.appendChild(go);
  }
  items.forEach(function(it){
    var r = el('<div class="s"><span class="t">'+esc(it.title||it.url)+'</span><span class="u">'+esc(it.url)+'</span></div>');
    r.onclick = function(){ sugg.style.display='none'; cmd({a:'nav', id:-1, url:it.url}); };
    sugg.appendChild(r);
  });
  sugg.style.display = (q.length>0 || items.length) ? 'block' : 'none';
}

function setProgress(p){
  var f = document.getElementById('progf');
  if(f) f.style.width = (p >= 100 ? 0 : p) + '%';
}

var THUMBS = {};
function refreshThumbs(){ try { if(hasNative && Android.getThumbs) THUMBS = jparse(Android.getThumbs(), {}); } catch(e){} }
function dbgLine(){
  var n = allTabs().length;
  var ids = allTabs().map(function(t){ return t.id; }).join(',');
  return 'debug: tabs='+n+' active='+(S?S.activeId:'?')+' ids=['+ids+'] state#'+(S&&S.seq!=null?S.seq:'-')+(S&&S.err?' ERR '+S.err:'')+' v1.6';
}
function allTabs(){ return (S && S.tabs) || []; }

function activeTab(){
  if(!S || !S.tabs) return null;
  if(S.split && S.split.mode && S.split.mode !== 'none'){
    var pid = S.split.focus === 0 ? S.split.p0 : S.split.p1;
    for(var i=0;i<S.tabs.length;i++) if(S.tabs[i].id === pid) return S.tabs[i];
  }
  for(var j=0;j<S.tabs.length;j++) if(S.tabs[j].id === S.activeId) return S.tabs[j];
  return null;
}

/* ==================== BOTTOM BAR ==================== */
function svgIcon(name){
  var P = {
    back:'<path d="M15 4l-8 8 8 8"/>',
    fwd:'<path d="M9 4l8 8-8 8"/>',
    reload:'<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 3v5h-5"/>',
    home:'<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
    dl:'<path d="M12 4v10m0 0l-4-4m4 4l4-4"/><path d="M5 20h14"/>',
    tabs:'<rect x="7" y="7" width="12" height="12" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"/>'
  }[name] || '';
  return '<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+P+'</svg>';
}

function renderBottom(){
  var t = activeTab();
  app.innerHTML = '';
  var bar = el('<div class="bottombar"></div>');
  function b(icon, label, fn, off){
    var x = el('<button class="bbtn'+(off?' off':'')+'">'+svgIcon(icon)+'<small>'+label+'</small></button>');
    x.onclick = fn; return x;
  }
  bar.appendChild(b('back','Back', function(){ cmd({a:'back', id:-1}); }, !(t&&t.canBack)));
  bar.appendChild(b('fwd','Fwd', function(){ cmd({a:'fwd', id:-1}); }, !(t&&t.canFwd)));
  bar.appendChild(b('reload','Reload', function(){ cmd({a:'reload', id:-1}); }));
  bar.appendChild(b('home','Home', function(){ cmd({a:'home', id:-1}); }));
  bar.appendChild(b('dl','Downloads', function(){ cmd({a:'sheet', page:'downloads'}); }));
  bar.appendChild(b('tabs','Tabs', function(){ cmd({a:'sheet', page:'tabs'}); }));
  app.appendChild(bar);
}

/* ==================== render root ==================== */
function render(){
  try {
    applyTheme();
    if(ROLE === 'top') renderTop();
    else if(ROLE === 'bottom') renderBottom();
    else renderSheet();
  } catch(err){
    showErr(err && err.message ? err.message : String(err));
  }
}

refreshState(); refreshDls(); refreshOta(); render();
setInterval(function(){ if(ROLE==='sheet' && page==='downloads'){ refreshDls(); render(); } }, 1500);


/* ==================== SHEET ==================== */
var dlPromptData = null;
var fpData = null;

function renderSheet(){
  applyTheme();
  app.innerHTML = '';
  document.body.classList.toggle('half', page==='dlprompt');
  if(page==='dlprompt'){ renderDlHalf(); return; }
  var sh = el('<div class="sheet"></div>');
  var titles = {tabs:'Tabs', menu:'Menu', downloads:'Downloads', history:'History',
    bookmarks:'Bookmarks', update:'App update', settings:'Settings', storage:'Download storage', dlprompt:'Download', folderpick:'Choose folder'};
  var head = el('<div class="sh-head"></div>');
  head.appendChild(el('<h2>'+esc(titles[page]||page)+'</h2>'));
  var cls = el('<button class="sh-close">✕</button>');
  cls.onclick = function(){ cmd({a:'sheet.close'}); };
  head.appendChild(cls);
  sh.appendChild(head);
  var body = el('<div class="sh-body"></div>');
  sh.appendChild(body);
  app.appendChild(sh);

  if(page==='menu') sheetMenu(body);
  else if(page==='tabs') sheetTabs(body);
  else if(page==='downloads') sheetDownloads(body);
  else if(page==='history') sheetHistory(body);
  else if(page==='bookmarks') sheetBookmarks(body);
  else if(page==='settings') sheetSettings(body);
  else if(page==='storage') sheetStorage(body);
  else if(page==='folderpick') sheetFolderpick(body);
  else if(page==='dlprompt') sheetDlPrompt(body);
  else if(page==='update') sheetUpdate(body);
}

function onPicked(e){
  if(page === 'storage') render();
}

/* ---------- menu ---------- */
function sheetMenu(body){
  var t = activeTab();
  var g = el('<div class="menu-grid"></div>');
  function item(icon, label, fn){
    var b = el('<button class="menu-item"><span class="ic">'+icon+'</span>'+esc(label)+'</button>');
    b.onclick = fn; g.appendChild(b);
  }
  item('＋','New tab', function(){ cmd({a:'newTab'}); cmd({a:'sheet.close'}); });
  item('🕶','Incognito tab', function(){ cmd({a:'newIncognito'}); cmd({a:'sheet.close'}); });
  item('★','Bookmark this page', function(){
    if(t) cmd({a:'bm.add', title:t.title||t.url, url:t.url, folderId:0});
  });
  item('⬇','Downloads', function(){ UI.go('downloads'); });
  item('🕘','History', function(){ UI.go('history'); });
  item('★','Bookmarks', function(){ UI.go('bookmarks'); });
  item('⬌','Split: left + right', function(){ cmd({a:'split', mode:'h'}); cmd({a:'sheet.close'}); });
  item('⬍','Split: top + bottom', function(){ cmd({a:'split', mode:'v'}); cmd({a:'sheet.close'}); });
  if(S && S.split && S.split.mode && S.split.mode !== 'none'){
    var ex = el('<button class="menu-item"><span class="ic">⛶</span>Exit split screen</button>');
    ex.onclick = function(){ cmd({a:'split', mode:'none'}); cmd({a:'sheet.close'}); };
    g.appendChild(ex);
  }
  item('🖥','Desktop site: '+((t&&t.desktop)?'ON':'off'), function(){
    if(t){ cmd({a:'desktop', id:t.id, on:!(t&&t.desktop)}); cmd({a:'sheet.close'}); }
  });
  item('⛶','Full screen browsing', function(){ cmd({a:'fullscreen', on:true}); cmd({a:'sheet.close'}); });
  item('📋','Copy URL', function(){ cmd({a:'copyUrl', id:-1}); cmd({a:'sheet.close'}); });
  item('↗','Share page', function(){ cmd({a:'shareUrl', id:-1}); cmd({a:'sheet.close'}); });
  item('🔁','Restore closed tab', function(){ UI.go('history'); });
  item('📁','Download storage', function(){ UI.go('storage'); });
  item(OTA.status==='available'||OTA.status==='needapk'?'🔔':'⟳','Update'+(OTA.status==='available'||OTA.status==='needapk'?' available':''), function(){ UI.go('update'); cmd({a:'ota.check'}); });
  item('⚙','Settings', function(){ UI.go('settings'); });
  body.appendChild(g);
  if(S && S.split && S.split.mode && S.split.mode !== 'none'){
    var h = el('<div class="h3">Assign tabs to panels</div>');
    body.appendChild(h);
    allTabs().forEach(function(tab){
      var cur = tab.panel === 0 ? ' (left/top panel)' : (tab.panel === 1 ? ' (right/bottom panel)' : '');
      var r = el('<button class="menu-item full"><span class="ic">▸</span>'+esc(tab.title||tab.url)+esc(cur)+'</button>');
      r.onclick = function(){
        cmd({a:'assign', panel:(S.split&&S.split.focus)||0, id:tab.id});
        cmd({a:'sheet.close'});
      };
      body.appendChild(r);
    });
    var note = el('<div class="empty">Tap a panel header to focus it, then assign a tab here.</div>');
    body.appendChild(note);
  }
}

/* ---------- tabs switcher ---------- */
var tabsLayout = null;
var dragId = null;

function sheetTabs(body){
  var act = el('<div class="sh-actions"></div>');
  var lay = tabsLayout || (S && S.settings && S.settings.tabLayout) || 'grid';
  var cg = el('<button class="chip'+(lay==='grid'?' on':'')+'">Grid</button>');
  cg.onclick = function(){ tabsLayout='grid'; cmd({a:'set', k:'tabLayout', v:'grid'}); render(); };
  var cl = el('<button class="chip'+(lay==='list'?' on':'')+'">List</button>');
  cl.onclick = function(){ tabsLayout='list'; cmd({a:'set', k:'tabLayout', v:'list'}); render(); };
  var nw = el('<button class="chip">＋ New tab</button>');
  nw.onclick = function(){ cmd({a:'newTab'}); cmd({a:'sheet.close'}); };
  var inc = el('<button class="chip">🕶 Incognito</button>');
  inc.onclick = function(){ cmd({a:'newIncognito'}); cmd({a:'sheet.close'}); };
  act.appendChild(cg); act.appendChild(cl); act.appendChild(nw); act.appendChild(inc);
  body.parentNode.insertBefore(act, body);

  refreshThumbs();
  body.parentNode.insertBefore(el('<div class="dbg">'+esc(dbgLine())+'</div>'), body);
  var tlist = allTabs();
  if(!tlist.length){ body.appendChild(el('<div class="empty">No tabs</div>')); return; }
  var cont = el(lay==='grid' ? '<div class="grid"></div>' : '<div class="list"></div>');
  var ordered = tlist;
  ordered.forEach(function(tab){
    cont.appendChild(lay==='grid' ? tabCard(tab) : tabRow(tab));
  });
  body.appendChild(cont);
}

function tabOps(tab){
  var row = el('<div class="row"></div>');
  var pin = el('<button>'+(tab.pinned?'📌':'📍')+'</button>');
  pin.title = tab.pinned ? 'Unpin' : 'Pin';
  pin.onclick = function(e){ e.stopPropagation(); cmd({a:'pin', id:tab.id, on:!tab.pinned}); };
  var dup = el('<button>⧉</button>');
  dup.title = 'Duplicate';
  dup.onclick = function(e){ e.stopPropagation(); cmd({a:'duplicate', id:tab.id}); };
  var cls = el('<button style="color:var(--danger)">✕</button>');
  cls.title = 'Close';
  cls.onclick = function(e){ e.stopPropagation(); cmd({a:'closeTab', id:tab.id}); };
  row.appendChild(pin); row.appendChild(dup); row.appendChild(cls);
  return row;
}

function tabCard(tab){
  var c = el('<div class="tcard'+(tab.id===S.activeId?' active':'')+'"></div>');
  var badges = '<div class="badges">'+(tab.incognito?'<span class="badge inc">Incognito</span>':'')+
    (tab.pinned?'<span class="badge pin">Pinned</span>':'')+
    (tab.panel>=0?'<span class="badge">Panel '+(tab.panel+1)+'</span>':'')+
    (tab.category?'<span class="badge">'+esc(tab.category)+'</span>':'')+'</div>';
  c.appendChild(el(badges));
  var letter = (tab.title||'?').trim().charAt(0).toUpperCase() || '?';
  var th = THUMBS[String(tab.id)];
  if(th){ var tdv = el('<div class="thumb"></div>'); tdv.style.backgroundImage='url('+th+')'; tdv.style.backgroundSize='cover'; tdv.style.backgroundPosition='top center'; c.appendChild(tdv); }
  else c.appendChild(el('<div class="thumb">'+esc(letter)+'</div>'));
  c.appendChild(el('<div class="t">'+esc(tab.title||'New tab')+'</div>'));
  c.appendChild(el('<div class="u">'+esc(host(tab.url))+'</div>'));
  c.appendChild(tabOps(tab));
  c.onclick = function(){ cmd({a:'activate', id:tab.id}); cmd({a:'sheet.close'}); };
  return c;
}

function tabRow(tab){
  var r = el('<div class="listitem'+(tab.id===S.activeId?' active':'')+'" draggable="false"></div>');
  var handle = el('<span class="drag">⠿</span>');
  handle.style.touchAction = 'none';
  r.appendChild(handle);
  var tt = el('<div class="tt"><div class="t">'+esc(tab.title||'New tab')+
    (tab.incognito?' 🕶':'')+(tab.pinned?' 📌':'')+'</div><div class="u">'+esc(host(tab.url))+'</div></div>');
  r.appendChild(tt);
  r.appendChild(tabOps(tab));
  r.onclick = function(){ cmd({a:'activate', id:tab.id}); cmd({a:'sheet.close'}); };

  /* touch drag reorder via handle */
  handle.addEventListener('touchstart', function(ev){
    dragId = tab.id;
    r.classList.add('dragging');
    ev.preventDefault();
  }, {passive:false});
  handle.addEventListener('touchmove', function(ev){
    var y = ev.touches[0].clientY;
    var items = r.parentNode.children;
    for(var i=0;i<items.length;i++){
      var it = items[i];
      if(it === r) continue;
      var rc = it.getBoundingClientRect();
      if(y > rc.top && y < rc.bottom){
        r.parentNode.insertBefore(r, y < rc.top + rc.height/2 ? it : it.nextSibling);
        break;
      }
    }
    ev.preventDefault();
  }, {passive:false});
  handle.addEventListener('touchend', function(){
    r.classList.remove('dragging');
    var items = r.parentNode.children;
    for(var i=0;i<items.length;i++){
      if(items[i] === r){ cmd({a:'move', id:dragId, to:i}); break; }
    }
    dragId = null;
  });
  return r;
}

/* ---------- downloads ---------- */
var dlSearch = '';
var dlView = 'all';        // all | tab
var dlSort = 'newest';     // newest | oldest | name | size
var dlCat = 'all';
var CATS = ['Music','Image','Video','Documents','APK Files','ZIP Files','Other Downloads'];

function sheetDownloads(body){
  var act = el('<div class="sh-actions"></div>');
  var cv = el('<button class="chip'+(dlView==='all'?' on':'')+'">All downloads</button>');
  cv.onclick = function(){ dlView='all'; render(); };
  var ct = el('<button class="chip'+(dlView==='tab'?' on':'')+'">This tab</button>');
  ct.onclick = function(){ dlView='tab'; render(); };
  act.appendChild(cv); act.appendChild(ct);
  var sort = document.createElement('select');
  sort.style.cssText = 'background:var(--bg2);border:1px solid var(--line);color:var(--txt);border-radius:18px;padding:7px 10px;font-size:13px;';
  [['newest','Newest'],['oldest','Oldest'],['name','Name'],['size','Size']].forEach(function(o){
    var op = document.createElement('option'); op.value=o[0]; op.textContent='Sort: '+o[1];
    if(o[0]===dlSort) op.selected=true; sort.appendChild(op);
  });
  sort.onchange = function(){ dlSort = sort.value; render(); };
  act.appendChild(sort);
  body.parentNode.insertBefore(act, body);

  if(dlView === 'tab') tabDlHeader(body);

  var cf = el('<div class="sh-actions" style="border-bottom:none;padding-bottom:0"></div>');
  ['all'].concat(CATS).forEach(function(c){
    var b = el('<button class="chip'+(dlCat===c?' on':'')+'">'+esc(c==='all'?'All types':c)+'</button>');
    b.onclick = function(){ dlCat = c; render(); };
    cf.appendChild(b);
  });
  body.parentNode.insertBefore(cf, body);

  var srch = document.createElement('input');
  srch.className = 'search'; srch.placeholder = 'Search downloads';
  srch.value = dlSearch;
  srch.oninput = function(){ dlSearch = srch.value; renderList(); };
  body.appendChild(srch);
  var listWrap = el('<div id="dllist"></div>');
  body.appendChild(listWrap);

  function renderList(){
    listWrap.innerHTML = '';
    var items = DLS.slice();
    if(dlView === 'tab'){
      var t = activeTab();
      items = t ? items.filter(function(d){ return d.tabKey === t.key; }) : [];
    }
    if(dlCat !== 'all') items = items.filter(function(d){ return d.category === dlCat; });
    if(dlSearch.trim()){
      var q = dlSearch.trim().toLowerCase();
      items = items.filter(function(d){ return (d.fileName||'').toLowerCase().indexOf(q) >= 0; });
    }
    if(dlSort==='newest') items.sort(function(a,b){ return b.createdAt-a.createdAt; });
    else if(dlSort==='oldest') items.sort(function(a,b){ return a.createdAt-b.createdAt; });
    else if(dlSort==='name') items.sort(function(a,b){ return (a.fileName||'').localeCompare(b.fileName||''); });
    else if(dlSort==='size') items.sort(function(a,b){ return (b.total||0)-(a.total||0); });
    if(!items.length){ listWrap.appendChild(el('<div class="empty">No downloads here</div>')); return; }
    items.forEach(function(d){ listWrap.appendChild(dlCard(d)); });
  }
  renderList();
}

function tabDlHeader(body){
  var t = activeTab();
  if(!t){ body.appendChild(el('<div class="empty">No active tab</div>')); return; }
  var box = el('<div class="dl"></div>');
  box.appendChild(el('<div class="name">'+esc(t.title||'Current tab')+(t.incognito?' 🕶':'')+'</div>'));
  box.appendChild(el('<div class="meta">Downloads from this tab go to:</div>'));
  box.appendChild(el('<div class="meta" style="font-size:12px;color:var(--txt)">📁 '+esc(t.folderLabel || (S&&S.settings&&S.settings.folderLabel) || 'Internal Storage/Download/Smiley Browser')+(t.folderLabel?'':' (common default)')+'</div>'));
  var row = el('<div class="row"></div>');
  var ch = el('<button>'+(t.folderLabel?'Change tab folder':'Set tab folder')+'</button>');
  ch.onclick = function(){ cmd({a:'tab.changeFolder', id:t.id}); };
  row.appendChild(ch);
  if(t.folderLabel){
    var cl = el('<button class="warn">Use common default</button>');
    cl.onclick = function(){ cmd({a:'tab.clearFolder', id:t.id}); };
    row.appendChild(cl);
  }
  var sel = document.createElement('select');
  sel.style.cssText = 'background:var(--bg3);border:none;color:var(--txt);border-radius:9px;padding:7px 8px;font-size:12px;';
  var o0 = document.createElement('option'); o0.value=''; o0.textContent='Category: none'; sel.appendChild(o0);
  CATS.forEach(function(c){
    var op = document.createElement('option'); op.value=c; op.textContent='Category: '+c;
    if(t.category===c) op.selected=true; sel.appendChild(op);
  });
  sel.onchange = function(){ cmd({a:'tab.setCategory', id:t.id, cat:sel.value}); };
  row.appendChild(sel);
  box.appendChild(row);
  body.appendChild(box);
}

function dlCard(d){
  var stNames = ['Waiting','Downloading','Paused','Done','Failed','Canceled'];
  var stClass = d.state===1?'run':(d.state===3?'ok':(d.state>=4?'bad':''));
  var c = el('<div class="dl"></div>');
  c.appendChild(el('<div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">'+
    '<div class="name">'+esc(d.fileName)+'</div><span class="state-pill '+stClass+'">'+stNames[d.state]+'</span></div>'));
  var meta = esc(d.category||d.mime||'');
  if(d.tabTitle) meta += ' · from tab: '+esc(d.tabTitle);
  c.appendChild(el('<div class="meta">'+meta+'</div>'));
  if(d.destLabel) c.appendChild(el('<div class="meta">📁 '+esc(d.destLabel)+'</div>'));
  var barCls = d.state===3?'done':(d.state>=4?'fail':'');
  var pct = (d.total>0) ? Math.min(100, Math.round(d.done*100/d.total)) : 0;
  var bar = el('<div class="bar '+barCls+'"><div style="width:'+(d.total>0?pct:(d.state===1?40:0))+'%"></div></div>');
  c.appendChild(bar);
  var info = '';
  if(d.state===1){
    info = fmtBytes(d.done)+' / '+fmtBytes(d.total)+' · '+fmtBytes(d.speed)+'/s';
    if(d.total>0 && d.speed>0){
      var secs = Math.round((d.total-d.done)/d.speed);
      info += ' · ~'+ (secs<60? secs+'s' : Math.floor(secs/60)+'m '+(secs%60)+'s')+' left';
    }
    if(d.total>0) info = pct+'% · '+info;
  } else if(d.state===3){ info = fmtBytes(d.total>0?d.total:d.done)+' · '+fmtTime(d.createdAt); }
  else if(d.state===4){ info = 'Failed: '+esc(d.error||'network error'); }
  else if(d.state===2){ info = 'Paused · '+fmtBytes(d.done)+(d.total>0?' / '+fmtBytes(d.total):''); }
  c.appendChild(el('<div class="meta">'+info+'</div>'));
  var row = el('<div class="row"></div>');
  function btn(label, fn, warn){
    var b = el('<button'+(warn?' class="warn"':'')+'>'+label+'</button>');
    b.onclick = fn; row.appendChild(b);
  }
  if(d.state===1 || d.state===0) btn('Pause', function(){ cmd({a:'dl.pause', did:d.id}); });
  if(d.state===2 || d.state===4) btn(d.state===4?'Retry':'Resume', function(){ cmd({a: d.state===4?'dl.retry':'dl.resume', did:d.id}); });
  if(d.state===4) btn('Change folder & retry', function(){ cmd({a:'dl.redest', did:d.id}); });
  if(d.state===1 || d.state===0 || d.state===2) btn('Cancel', function(){ cmd({a:'dl.cancel', did:d.id}); }, true);
  if(d.state===3 && d.hasFile){
    btn('Open', function(){ cmd({a:'dl.open', did:d.id}); });
    btn('Share', function(){ cmd({a:'dl.share', did:d.id}); });
    btn('Rename', function(){
      var n = prompt('Rename file', d.fileName);
      if(n && n !== d.fileName) cmd({a:'dl.rename', did:d.id, name:n});
    });
  }
  if(d.state>=3) btn('Delete record', function(){ cmd({a:'dl.remove', did:d.id, deleteFile:false}); });
  if(d.state===3 && d.hasFile) btn('Delete file', function(){
    if(confirm('Delete the downloaded file from storage?')) cmd({a:'dl.remove', did:d.id, deleteFile:true});
  }, true);
  c.appendChild(row);
  return c;
}

/* ---------- history ---------- */
var histSearch = '';

function sheetHistory(body){
  var act = el('<div class="sh-actions"></div>');
  var clr = el('<button class="chip">Clear all history</button>');
  clr.onclick = function(){ if(confirm('Clear all browsing history?')) cmd({a:'hist.clear'}); };
  act.appendChild(clr);
  body.parentNode.insertBefore(act, body);

  var srch = document.createElement('input');
  srch.className='search'; srch.placeholder='Search history';
  srch.value = histSearch;
  body.appendChild(srch);
  var list = el('<div></div>');
  body.appendChild(list);

  function load(){
    var h = hasNative ? jparse(Android.getHistory(srch.value.trim()), []) : [];
    list.innerHTML = '';
    if(!h.length){ list.appendChild(el('<div class="empty">No history</div>')); }
    h.forEach(function(e2){
      var r = el('<div class="hrow"><div class="tt"><div class="t">'+esc(e2.title||e2.url)+'</div>'+
        '<div class="u">'+esc(e2.url)+' · '+fmtTime(e2.time)+'</div></div></div>');
      var x = el('<button class="x">✕</button>');
      x.onclick = function(ev){ ev.stopPropagation(); cmd({a:'hist.del', hid:e2.id}); };
      r.appendChild(x);
      r.onclick = function(){ cmd({a:'newTab', url:e2.url}); cmd({a:'sheet.close'}); };
      list.appendChild(r);
    });
  }
  srch.oninput = function(){ histSearch = srch.value; load(); };
  load();

  var closed = hasNative ? jparse(Android.getClosed(), []) : [];
  body.appendChild(el('<div class="h3">Recently closed tabs</div>'));
  if(!closed.length){ body.appendChild(el('<div class="empty">Nothing here</div>')); return; }
  closed.forEach(function(e2, i){
    var r = el('<div class="hrow"><div class="tt"><div class="t">'+esc(e2.title||e2.url)+'</div>'+
      '<div class="u">'+esc(e2.url)+'</div></div></div>');
    var rs = el('<button class="chip">Restore</button>');
    rs.onclick = function(ev){ ev.stopPropagation(); cmd({a:'closed.restore', index:i}); };
    r.appendChild(rs);
    body.appendChild(r);
  });
  var cc = el('<div style="margin-top:10px"><button class="chip">Clear list</button></div>');
  cc.onclick = function(){ cmd({a:'closed.clear'}); };
  body.appendChild(cc);
}

/* ---------- bookmarks ---------- */
var bmFolder = 0;

function sheetBookmarks(body){
  var bm = hasNative ? jparse(Android.getBookmarks(), {items:[],folders:[]}) : {items:[],folders:[]};
  var act = el('<div class="sh-actions"></div>');
  var addP = el('<button class="chip">★ Add this page</button>');
  addP.onclick = function(){
    var t = activeTab();
    if(t) cmd({a:'bm.add', title:t.title||t.url, url:t.url, folderId:bmFolder});
  };
  var addM = el('<button class="chip">＋ Add manually</button>');
  addM.onclick = function(){
    var tt = prompt('Bookmark name'); if(!tt) return;
    var uu = prompt('Bookmark URL'); if(!uu) return;
    cmd({a:'bm.add', title:tt, url:uu, folderId:bmFolder});
  };
  var nf = el('<button class="chip">📁 New folder</button>');
  nf.onclick = function(){
    var n = prompt('Folder name'); if(!n) return;
    cmd({a:'bm.mkdir', name:n, parentId:bmFolder});
  };
  var ex = el('<button class="chip">Export</button>');
  ex.onclick = function(){ cmd({a:'bm.export'}); };
  var im = el('<button class="chip">Import</button>');
  im.onclick = function(){ if(hasNative) Android.importBookmarks(); };
  act.appendChild(addP); act.appendChild(addM); act.appendChild(nf); act.appendChild(ex); act.appendChild(im);
  body.parentNode.insertBefore(act, body);

  /* breadcrumb */
  var crumbs = [];
  var cur = bmFolder;
  var fmap = {};
  (bm.folders||[]).forEach(function(f){ fmap[f.id] = f; });
  while(cur && fmap[cur]){ crumbs.unshift(fmap[cur]); cur = fmap[cur].parent; }
  var bc = el('<div style="margin-bottom:10px"></div>');
  var rootB = el('<button class="chip">★ Bookmarks</button>');
  rootB.onclick = function(){ bmFolder = 0; render(); };
  bc.appendChild(rootB);
  crumbs.forEach(function(f){
    bc.appendChild(el('<span style="color:var(--txt2)"> › </span>'));
    var fb = el('<button class="chip">'+esc(f.name)+'</button>');
    fb.onclick = function(){ bmFolder = f.id; render(); };
    bc.appendChild(fb);
  });
  body.appendChild(bc);

  /* folders in current */
  (bm.folders||[]).filter(function(f){ return (f.parent||0) === bmFolder; }).forEach(function(f){
    var r = el('<div class="hrow"><div class="tt"><div class="t">📁 '+esc(f.name)+'</div></div></div>');
    var x = el('<button class="x">✕</button>');
    x.onclick = function(ev){ ev.stopPropagation(); if(confirm('Delete folder "'+f.name+'"? Items inside stay in parent.')) cmd({a:'bm.del', bid:f.id}); };
    r.appendChild(x);
    r.onclick = function(){ bmFolder = f.id; render(); };
    body.appendChild(r);
  });

  /* items */
  var items = (bm.items||[]).filter(function(it){ return (it.folder||0) === bmFolder; });
  if(!items.length && !(bm.folders||[]).some(function(f){ return (f.parent||0)===bmFolder; })){
    body.appendChild(el('<div class="empty">No bookmarks here yet</div>'));
  }
  items.forEach(function(it){
    var r = el('<div class="hrow"><div class="tt"><div class="t">'+esc(it.title||it.url)+'</div>'+
      '<div class="u">'+esc(it.url)+'</div></div></div>');
    var mv = el('<button class="x" title="Move to folder">📁</button>');
    mv.onclick = function(ev){
      ev.stopPropagation();
      var names = ['0: (root)'];
      (bm.folders||[]).forEach(function(f){ names.push(f.id+': '+f.name); });
      var pick = prompt('Move to folder id?\n'+names.join('\n'), String(it.folder||0));
      if(pick != null){ var fid = parseInt(pick,10); if(!isNaN(fid)) cmd({a:'bm.move', bid:it.id, folderId:fid}); }
    };
    var ed = el('<button class="x" title="Edit">✎</button>');
    ed.onclick = function(ev){
      ev.stopPropagation();
      var tt = prompt('Name', it.title); if(tt==null) return;
      var uu = prompt('URL', it.url); if(uu==null) return;
      cmd({a:'bm.edit', bid:it.id, title:tt, url:uu});
    };
    var x = el('<button class="x">✕</button>');
    x.onclick = function(ev){ ev.stopPropagation(); if(confirm('Delete bookmark?')) cmd({a:'bm.del', bid:it.id}); };
    r.appendChild(mv); r.appendChild(ed); r.appendChild(x);
    r.onclick = function(){ cmd({a:'newTab', url:it.url}); cmd({a:'sheet.close'}); };
    body.appendChild(r);
  });
}

/* ---------- settings ---------- */
function sheetSettings(body){
  var st = (S && S.settings) || {};
  function rowSwitch(title, desc, key, val){
    var r = el('<div class="srow"><div class="l"><div class="t">'+esc(title)+'</div>'+
      (desc?'<div class="d">'+esc(desc)+'</div>':'')+'</div></div>');
    var sw = el('<button class="switch'+(val?' on':'')+'"></button>');
    sw.onclick = function(){ cmd({a:'set', k:key, v:!val}); };
    r.appendChild(sw);
    return r;
  }
  function rowSelect(title, desc, key, val, opts){
    var r = el('<div class="srow"><div class="l"><div class="t">'+esc(title)+'</div>'+
      (desc?'<div class="d">'+esc(desc)+'</div>':'')+'</div></div>');
    var sel = document.createElement('select');
    opts.forEach(function(o){
      var op = document.createElement('option');
      op.value = o[0]; op.textContent = o[1];
      if(o[0] === val) op.selected = true;
      sel.appendChild(op);
    });
    sel.onchange = function(){ cmd({a:'set', k:key, v:sel.value}); };
    r.appendChild(sel);
    return r;
  }

  body.appendChild(rowSelect('Theme','Dark or light interface','theme', st.theme||'dark',
    [['dark','Dark'],['light','Light']]));
  body.appendChild(rowSelect('Search engine','Used for address bar searches','searchEngine', st.searchEngine||'google',
    [['google','Google'],['duckduckgo','DuckDuckGo'],['firefox','Firefox'],['bing','Bing']]));

  var hr = el('<div class="srow"><div class="l"><div class="t">Homepage</div>'+
    '<div class="d">Opened for new tabs and the Home button</div></div></div>');
  var hi = document.createElement('input');
  hi.type='text'; hi.placeholder='Blank start page (leave empty)'; hi.value = st.homepage||'';
  hi.onchange = function(){ cmd({a:'set', k:'homepage', v:hi.value.trim()}); };
  hr.appendChild(hi);
  body.appendChild(hr);

  var zr = el('<div class="srow"><div class="l"><div class="t">Font size</div>'+
    '<div class="d"><span id="zoomv">'+(st.textZoom||100)+'</span>% page text size</div></div></div>');
  var zi = document.createElement('input');
  zi.type='range'; zi.min=50; zi.max=200; zi.step=5; zi.value=st.textZoom||100;
  zi.oninput = function(){ document.getElementById('zoomv').textContent = zi.value; };
  zi.onchange = function(){ cmd({a:'set', k:'textZoom', v:parseInt(zi.value,10)}); };
  zr.appendChild(zi);
  body.appendChild(zr);

  body.appendChild(rowSelect('Tab switcher layout','Grid or list of tabs','tabLayout', st.tabLayout||'grid',
    [['grid','Grid'],['list','List']]));

  body.appendChild(el('<div class="h3">Downloads</div>'));
  body.appendChild(rowSwitch('Always ask where to save','Show folder choice before each download','askEveryTime', !!st.askEveryTime));
  body.appendChild(rowSwitch('Download security warnings','Warn before APK and other risky files','downloadWarnings', st.downloadWarnings !== false));
  body.appendChild(rowSwitch('Download notifications','Show progress in the status bar','dlNotif', st.dlNotif !== false));
  var sr = el('<div class="srow"><div class="l"><div class="t">Download folder</div>'+
    '<div class="d">'+esc(st.folderLabel||'Internal Storage/Download/Smiley Browser')+'</div></div></div>');
  var sb = el('<button class="chip">Change</button>');
  sb.onclick = function(){ UI.go('storage'); };
  sr.appendChild(sb);
  body.appendChild(sr);

  body.appendChild(el('<div class="h3">Privacy</div>'));
  body.appendChild(rowSwitch('Safe browsing','Warn about dangerous sites','safeBrowsing', st.safeBrowsing !== false));
  var pr = el('<div class="btnrow"></div>');
  var c1 = el('<button class="btn ghost">Clear cookies</button>');
  c1.onclick = function(){ if(confirm('Clear all cookies? You will be signed out of sites.')) cmd({a:'clearCookies'}); };
  var c2 = el('<button class="btn ghost">Clear cache</button>');
  c2.onclick = function(){ cmd({a:'clearCache'}); };
  var c3 = el('<button class="btn danger">Clear history</button>');
  c3.onclick = function(){ if(confirm('Clear all browsing history?')) cmd({a:'hist.clear'}); };
  pr.appendChild(c1); pr.appendChild(c2); pr.appendChild(c3);
  body.appendChild(pr);
  body.appendChild(el('<div class="verline">Smiley Browser · version 1.6</div>'));
  body.appendChild(el('<div class="dbg">'+esc(dbgLine())+'</div>'));
}

/* ---------- update ---------- */
function sheetUpdate(body){
  refreshOta();
  body.appendChild(el('<div class="dlp"><div class="fname">Smiley Browser '+esc(OTA.currentLabel||'')+'</div><div class="fmeta">Screens '+esc(OTA.currentStamp||'')+'</div></div>'));
  var msg = OTA.message || 'Tap check to look for updates.';
  body.appendChild(el('<div class="empty" style="padding:14px 0">'+esc(msg)+'</div>'));
  var st = OTA.status;
  var row = el('<div class="btnrow"></div>');
  if(st==='available'){
    var b = el('<button class="btn">Update now</button>'); b.onclick = function(){ cmd({a:'ota.apply'}); }; row.appendChild(b);
  } else if(st==='needapk'){
    var b2 = el('<button class="btn">Open APK download</button>'); b2.onclick = function(){ cmd({a:'ota.apply'}); }; row.appendChild(b2);
  }
  if(st!=='checking' && st!=='applying'){
    var c = el('<button class="btn ghost">Check for updates</button>'); c.onclick = function(){ cmd({a:'ota.check'}); }; row.appendChild(c);
  }
  body.appendChild(row);
}

/* ---------- storage ---------- */
function sheetStorage(body){
  var st = (S && S.settings) || {};
  body.appendChild(el('<div class="h3">Current download folder</div>'));
  body.appendChild(el('<div class="menu-item full"><span class="ic">📁</span>'+
    esc(st.folderLabel || 'Internal Storage/Download/Smiley Browser')+'</div>'));
  body.appendChild(el('<div class="empty" style="padding:14px 0">Every new download from every tab is saved here automatically. You will not be asked each time unless you turn on “Ask every time”.</div>'));

  var r1 = el('<button class="btn" style="width:100%;margin-top:6px">Choose or create a folder</button>');
  r1.onclick = function(){ cmd({a:'fp.open', req:'settings', root:'downloads', back:'storage'}); };
  body.appendChild(r1);
  var hint = el('<div class="empty" style="padding:12px 0">Pick any folder inside the Smiley Browser area, or create a new one. Everything stays inside the app, no system file picker.</div>');
  body.appendChild(hint);
  var r2 = el('<button class="btn ghost" style="width:100%;margin-top:6px">Reset to default (Download/Smiley Browser)</button>');
  r2.onclick = function(){ cmd({a:'set', k:'resetFolder', v:true}); render(); };
  body.appendChild(r2);

  body.appendChild(el('<div class="h3">Options</div>'));
  var r = el('<div class="srow"><div class="l"><div class="t">Ask every time</div>'+
    '<div class="d">Show a folder choice before each download</div></div></div>');
  var sw = el('<button class="switch'+(st.askEveryTime?' on':'')+'"></button>');
  sw.onclick = function(){ cmd({a:'set', k:'askEveryTime', v:!st.askEveryTime}); };
  r.appendChild(sw);
  body.appendChild(r);

  if(st.folderUri){
    body.appendChild(el('<div class="h3">Saved location</div>'));
    body.appendChild(el('<div class="meta" style="font-size:11px;color:var(--txt2);word-break:break-all">'+esc(st.folderUri)+'</div>'));
  }

  body.appendChild(el('<div class="h3">Category folders</div>'));
  body.appendChild(el('<div class="empty" style="padding:6px 0 12px">Files of each type can go to their own folder. Tabs can also be assigned a category from Downloads › This tab.</div>'));
  var cats = (S && S.catFolders) || {};
  CATS.forEach(function(cat){
    var cfg = cats[cat];
    var r = el('<div class="srow"><div class="l"><div class="t">'+esc(cat)+'</div>'+
      '<div class="d">'+esc(cfg ? cfg.label : 'Uses the common folder above')+'</div></div></div>');
    var b = el('<button class="chip">'+(cfg?'Change':'Set folder')+'</button>');
    b.onclick = function(){ cmd({a:'cat.changeFolder', cat:cat}); };
    r.appendChild(b);
    if(cfg){
      var x = el('<button class="chip">✕</button>');
      x.onclick = function(){ cmd({a:'cat.clearFolder', cat:cat}); };
      r.appendChild(x);
    }
    body.appendChild(r);
  });
}

/* ---------- in-app folder picker ---------- */
function fpReqTitle(req){
  if(req === 'once') return 'Choose a folder for this download';
  if(req === 'tab') return 'Default folder for this tab';
  if(req && req.indexOf('redest:') === 0) return 'Save this download in';
  if(req && req.indexOf('tabset:') === 0) return 'Default folder for this tab';
  if(req && req.indexOf('cat:') === 0) return 'Folder for ' + req.slice(4);
  return 'Default download folder';
}
function sheetFolderpick(body){
  var fp = fpData || {req:'settings', root:'downloads', path:'Download/Smiley Browser', back:''};
  var data = hasNative ? jparse(Android.getFolders(fp.root, fp.path), null) :
    (window.__folders || {root:fp.root, path:fp.path, label:'Internal Storage/'+fp.path, folders:['Wallpapers','Music'], canUp:false});
  if(data && data.path) fp.path = data.path;
  body.appendChild(el('<div class="empty" style="padding:2px 0 10px">'+esc(fpReqTitle(fp.req))+'</div>'));
  body.appendChild(el('<div class="menu-item full"><span class="ic">\ud83d\udcc1</span>'+esc((data && data.label) || ('Internal Storage/'+fp.path))+'</div>'));
  if(data && data.canUp){
    var up = el('<div class="hrow"><div class="tt"><div class="t">\u2b06 ..</div></div></div>');
    up.onclick = function(){
      var p = fp.path; var i = p.lastIndexOf('/');
      cmd({a:'fp.nav', req:fp.req, root:fp.root, path:i>0?p.slice(0,i):p, back:fp.back||''});
    };
    body.appendChild(up);
  }
  ((data && data.folders) || []).forEach(function(name){
    var r = el('<div class="hrow"><div class="tt"><div class="t">\ud83d\udcc1 '+esc(name)+'</div></div></div>');
    r.onclick = function(){ cmd({a:'fp.nav', req:fp.req, root:fp.root, path:fp.path+'/'+name, back:fp.back||''}); };
    body.appendChild(r);
  });
  if(!data || !(data.folders || []).length){
    body.appendChild(el('<div class="empty" style="padding:8px 0">No subfolders here yet</div>'));
  }
  var mk = el('<div class="mkrow"></div>');
  var mi = document.createElement('input'); mi.type='text'; mi.placeholder='New folder name';
  var mb = el('<button class="btn ghost">Create</button>');
  mb.onclick = function(){ var n = mi.value.trim(); if(n) cmd({a:'fp.mkdir', req:fp.req, rel:fp.path, name:n, back:fp.back||''}); };
  mk.appendChild(mi); mk.appendChild(mb);
  body.appendChild(mk);
  var row = el('<div class="btnrow" style="margin-top:10px"></div>');
  var use = el('<button class="btn">Use this folder</button>');
  use.onclick = function(){ cmd({a:'fp.select', req:fp.req, rel:fp.path, back:fp.back||''}); };
  var ca = el('<button class="btn ghost">Cancel</button>');
  ca.onclick = function(){ cmd({a:'fp.cancel', req:fp.req}); };
  row.appendChild(use); row.appendChild(ca);
  body.appendChild(row);
}

/* ---------- download prompt ---------- */
function renderDlHalf(){
  var d = dlPromptData || {};
  var wrap = el('<div class="halfwrap"></div>');
  var back = el('<div class="halfback"></div>');
  back.onclick = function(){ cmd({a:'dl.confirm', action:'cancel'}); };
  var pan = el('<div class="halfpanel dlp"></div>');
  pan.appendChild(el('<div class="grab"></div>'));
  pan.appendChild(el('<div class="fname">'+esc(d.name||'file')+'</div>'));
  pan.appendChild(el('<div class="fmeta">'+esc(d.mime||'unknown type')+
    (d.size>0 ? ' \u00b7 '+fmtBytes(d.size) : ' \u00b7 size unknown')+'</div>'));
  if(d.warn) pan.appendChild(el('<div class="warnbox">\u26a0 This file type can harm your device. Only download it if you trust the source.</div>'));
  pan.appendChild(el('<div class="kv"><span>Save to</span><span>\ud83d\udcc1 '+esc(d.dest||'')+'</span></div>'));
  pan.appendChild(el('<div class="kv"><span>Type</span><span>'+esc(d.category||'Other Downloads')+'</span></div>'));
  pan.appendChild(el('<div class="kv"><span>From tab</span><span>'+esc(d.tab||'')+'</span></div>'));
  var row = el('<div class="btnrow"></div>');
  var dl = el('<button class="btn">Download</button>');
  dl.onclick = function(){ cmd({a:'dl.confirm', action:'default'}); };
  var ca = el('<button class="btn ghost">Cancel</button>');
  ca.onclick = function(){ cmd({a:'dl.confirm', action:'cancel'}); };
  row.appendChild(dl); row.appendChild(ca);
  pan.appendChild(row);
  var row2 = el('<div class="btnrow"></div>');
  var br = el('<button class="btn ghost">Choose folder (this time)</button>');
  br.onclick = function(){ cmd({a:'dl.confirm', action:'browse'}); };
  var ch = el('<button class="btn ghost">Set default folder for this tab</button>');
  ch.onclick = function(){ cmd({a:'dl.confirm', action:'tabfolder'}); };
  row2.appendChild(br); row2.appendChild(ch);
  pan.appendChild(row2);
  var mkrow = el('<div class="mkrow"></div>');
  var mi = document.createElement('input'); mi.type='text'; mi.placeholder='New folder name';
  var mt = el('<button class="btn ghost">Create + tab default</button>');
  mt.onclick = function(){ if(mi.value.trim()) cmd({a:'dl.mkdir', name:mi.value.trim(), scope:'tab'}); };
  var mo = el('<button class="btn ghost">Create (once)</button>');
  mo.onclick = function(){ if(mi.value.trim()) cmd({a:'dl.mkdir', name:mi.value.trim(), scope:'once'}); };
  mkrow.appendChild(mi); mkrow.appendChild(mt); mkrow.appendChild(mo);
  pan.appendChild(mkrow);
  wrap.appendChild(back); wrap.appendChild(pan);
  app.appendChild(wrap);
}

function sheetDlPrompt(body){ renderDlHalf(); }

})();
