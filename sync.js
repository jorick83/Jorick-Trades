(() => {
  'use strict';
  const cfg = window.JORICK_SYNC_CONFIG || {};
  const key = 'vpj-trades-v3';
  const sessionKey = 'jorick-sync-session-v1';
  const storedSession = () => {
    try { return JSON.parse(sessionStorage.getItem(sessionKey) || localStorage.getItem(sessionKey) || 'null'); }
    catch { return null; }
  };
  const clearSession = () => { sessionStorage.removeItem(sessionKey); localStorage.removeItem(sessionKey); };
  function persistSession(remember) {
    clearSession();
    const storage = remember ? localStorage : sessionStorage;
    storage.setItem(sessionKey, JSON.stringify({ refresh, userId }));
  }
  const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
  const anon = String(cfg.supabaseAnonKey || '');
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base) && anon.length > 20 && !anon.includes('YOUR-');
  const root = document.getElementById('sync-root');
  const status = document.getElementById('sync-status');
  let access = null, refresh = null, userId = null, booted = false, busy = false, timer = null;
  let lastSaved = null;
  let remoteUpdatedAt = null;
  function showUpdated(){const e=document.getElementById('sync-updated');if(e)e.textContent=remoteUpdatedAt?'Journal uppdaterad: '+new Date(remoteUpdatedAt).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'}):'Journalens uppdateringstid saknas';}
  const nativeSet = Storage.prototype.setItem;
  const nativeRemove = Storage.prototype.removeItem;
  const authHeaders = () => ({ apikey: anon, Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' });
  const say = (message, error = false) => { const target = booted ? document.getElementById('sync-bar-text') : status; target.textContent = message; target.style.color = error ? '#fca5a5' : '#93c5fd'; };
  const safeJSON = text => { try { const val = JSON.parse(text); return Array.isArray(val) ? val : null; } catch { return null; } };
  function launch() {
    if (booted) return;
    booted = true;
    root.hidden = true;
    root.style.display = 'none';
    document.getElementById('sync-bar').hidden = false;
    const stamp=document.createElement('div');stamp.id='sync-updated';stamp.style.cssText='font-size:11px;color:#cbd5e1;margin-top:5px';document.getElementById('sync-bar').append(stamp);showUpdated();
    const s = document.createElement('script');
    s.type = 'module';
    s.src = './assets/index-B9Kc_f47.js?v=20261223-confirmation-journal';
    document.body.appendChild(s);
    refreshTradingDays();
    scheduleTradingDayRender();
    // Keep the legacy scalping dashboard available to older page versions.
    if (!document.getElementById('jorick-fair-price-template')) setupMicroRangeProgress();
  }
  async function request(path, options = {}) {
    const response = await fetch(base + path, { ...options, headers: { ...authHeaders(), ...(options.headers || {}) }, cache: 'no-store' });
    if (!response.ok) {
      let msg = `HTTP ${response.status}`;
      try { const data = await response.json(); msg = data.msg || data.message || data.error_description || msg; } catch {}
      throw new Error(msg);
    }
    if (response.status === 204) return null;
    return response.json();
  }
  async function login(email, password) {
    const res = await fetch(`${base}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const data = await res.json();
    if (!res.ok || !data.access_token) throw new Error(data.msg || data.error_description || data.message || 'Inloggningen misslyckades');
    access = data.access_token;
    refresh = data.refresh_token;
    userId = data.user.id;
  }
  async function refreshToken() {
    if (!refresh) throw new Error('Logga in igen.');
    const res = await fetch(`${base}/auth/v1/token?grant_type=refresh_token`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refresh }) });
    const data = await res.json();
    if (!res.ok || !data.access_token) throw new Error('Sessionen har gått ut. Logga in igen.');
    access = data.access_token;
    refresh = data.refresh_token;
    persistSession(localStorage.getItem(sessionKey) !== null);
  }
  async function withRefresh(fn) {
    try { return await fn(); }
    catch (err) { if (!String(err.message).includes('401') && !String(err.message).toLowerCase().includes('jwt')) throw err; await refreshToken(); return fn(); }
  }
function setupMicroRangeProgress() {
 const app=document.getElementById('root'),money=n=>new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(n);
 const add=(parent,tag,txt,style)=>{const e=document.createElement(tag);e.textContent=txt;if(style)e.style.cssText=style;parent.append(e);return e};
 let queued=false;
 async function refreshPanel(section){
  const btn=section.querySelector('button'),status=section.querySelector('[data-status]');btn.disabled=true;status.textContent='Hämtar resultat…';
  try {
   const rows=[];
   for(let offset=0;;offset+=500){
    const page=await withRefresh(()=>request('/rest/v1/micro_range_trades?user_id=eq.'+encodeURIComponent(userId)+'&select=id,symbol,quantity,entry_dt,exit_dt,entry_price,exit_price,net_profit_loss,account&order=exit_dt.asc,id.asc&limit=500&offset='+offset,{method:'GET'}));
    if(!Array.isArray(page))throw Error('Felaktigt databassvar');rows.push(...page);if(page.length<500)break;
   }
   if(!section.isConnected)return;
   const val=rows.map(t=>Number(t.net_profit_loss)),w=val.filter(n=>n>0),l=val.filter(n=>n<0),sum=a=>a.reduce((s,n)=>s+n,0);
   let net=0,peak=0,dd=0;const eq=[0];for(const n of val){net+=n;peak=Math.max(peak,net);dd=Math.max(dd,peak-net);eq.push(net)}
   const grid=section.querySelector('[data-kpis]');grid.replaceChildren();
   for(const [label,value,color] of [['Trades',rows.length],['Netto (export)',money(net),net>=0?'#6ee7b7':'#fca5a5'],['Win rate',rows.length?(100*w.length/rows.length).toFixed(1)+' %':'–'],['Profit factor',l.length?(sum(w)/-sum(l)).toFixed(2):w.length?'∞':'–'],['Expectancy',rows.length?money(net/rows.length):'–'],['Max drawdown',money(dd)]]){
    const d=add(grid,'div','','background:#14263b;border:1px solid #294259;border-radius:10px;padding:12px;min-width:0');
    add(d,'div',label,'color:#a8bdd3;font-size:12px');add(d,'div',String(value),'font-size:clamp(18px,2.1vw,25px);font-weight:700;overflow-wrap:anywhere;color:'+(color||'#f1f5f9'));
   }
   const daily=new Map();for(const t of rows){const date=String(t.exit_dt).slice(0,10),d=daily.get(date)||[0,0,0,0],n=Number(t.net_profit_loss);d[0]++;d[1]+=n>0?1:0;d[2]+=n<0?1:0;d[3]+=n;daily.set(date,d)}
   function row(body,cells,n){const tr=add(body,'tr','');cells.forEach((v,i)=>add(tr,'td',String(v??'–'),'padding:9px 10px;border-bottom:1px solid #294259;white-space:nowrap;'+(i===cells.length-1?'color:'+(n>=0?'#6ee7b7':'#fca5a5')+';font-weight:600;':'')))}
   const dayBody=section.querySelector('[data-daily]');dayBody.replaceChildren();for(const [date,d] of [...daily.entries()].reverse())row(dayBody,[date,d[0],d[1],d[2],money(d[3])],d[3]);
   const trades=section.querySelector('[data-trades]');trades.replaceChildren();const dateTime=t=>String(t).replace('T',' ').slice(0,19);
   for(const t of rows.slice(-100).reverse())row(trades,[dateTime(t.entry_dt),dateTime(t.exit_dt),t.symbol,Math.abs(Number(t.quantity)),t.entry_price,t.exit_price,t.account||'–',money(Number(t.net_profit_loss))],Number(t.net_profit_loss));
   section.querySelector('summary').textContent='Affärslista (senaste '+Math.min(rows.length,100)+' av '+rows.length+')';
   section.querySelector('[data-count]').textContent=rows.length+' trades · '+daily.size+' handelsdagar · '+w.length+' vinster / '+l.length+' förluster';
   const canvas=section.querySelector('canvas'),ctx=canvas.getContext('2d');const width=Math.max(280,canvas.clientWidth),height=220,dpr=Math.min(2,window.devicePixelRatio||1);canvas.width=width*dpr;canvas.height=height*dpr;ctx.scale(dpr,dpr);
   const min=Math.min(...eq,0),max=Math.max(...eq,0),pad=(max-min||1)*.08,lo=min-pad,hi=max+pad,x=i=>60+(width-74)*i/Math.max(1,eq.length-1),y=v=>12+182*(hi-v)/(hi-lo);
   ctx.font='11px system-ui';ctx.textBaseline='middle';ctx.fillStyle='#94a3b8';ctx.strokeStyle='#294259';
   for(let i=0;i<5;i++){const n=hi-(hi-lo)*i/4,pos=y(n);ctx.beginPath();ctx.moveTo(60,pos);ctx.lineTo(width-14,pos);ctx.stroke();ctx.fillText(Math.round(n)+' USD',4,pos)}
   ctx.setLineDash([4,4]);ctx.strokeStyle='#64748b';ctx.beginPath();ctx.moveTo(60,y(0));ctx.lineTo(width-14,y(0));ctx.stroke();ctx.setLineDash([]);ctx.strokeStyle='#6ee7b7';ctx.lineWidth=2.5;ctx.beginPath();eq.forEach((n,i)=>i?ctx.lineTo(x(i),y(n)):ctx.moveTo(x(i),y(n)));ctx.stroke();ctx.fillText('0',60,211);ctx.textAlign='right';ctx.fillText((eq.length-1)+' trades',width-14,211);
   status.textContent=rows.length?'Hämtat från Supabase · '+new Date().toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'}):'Inga importerade trades ännu.';
  }catch(e){if(section.isConnected)status.textContent='Kunde inte hämta resultaten: '+e.message}finally{btn.disabled=false}
 }
 function mount(){
  queued=false;const panel=app.querySelector('[role="tabpanel"][data-value="micro-range-scalping"], [role="tabpanel"][id$="-content-micro-range-scalping"]');
  if(!panel||panel.hidden||panel.getAttribute('data-state')==='inactive'||!panel.firstElementChild||panel.querySelector('#jorick-micro-progress'))return;
  const section=document.createElement('section');section.id='jorick-micro-progress';section.style.cssText='padding:clamp(14px,2.5vw,25px);background:#0a1729;border:1px solid #285477;border-radius:14px;color:#e2e8f0;margin-bottom:20px;min-width:0';
  section.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><h2 style="font-size:24px;font-weight:750;margin:0">Micro Range · Framsteg</h2><p data-count style="margin:5px 0;color:#a8bdd3;font-size:13px"></p></div><button type="button" style="border:1px solid #52709b;padding:8px 12px;border-radius:8px;background:#17263d;color:#dbeafe;cursor:pointer">Hämta senaste</button></div><p data-status role="status" style="font-size:12px;color:#94a3b8;margin:8px 0 14px"></p><div data-kpis style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px"></div><h3 style="font-size:16px;font-weight:650;margin:22px 0 8px">Equitykurva · ackumulerat netto (USD)</h3><canvas aria-label="Ackumulerat nettoresultat per avslutad trade" role="img" style="display:block;width:100%;height:220px"></canvas><h3 style="font-size:16px;font-weight:650;margin:17px 0 8px">Resultat per dag</h3><div style="overflow:auto"><table style="width:100%;font-size:13px;text-align:left;border-collapse:collapse"><thead><tr><th style="padding:9px 10px">Datum</th><th>Trades</th><th>Vinster</th><th>Förluster</th><th>Netto</th></tr></thead><tbody data-daily></tbody></table></div><details style="margin-top:20px"><summary style="cursor:pointer;font-weight:650">Affärslista</summary><div style="overflow:auto;margin-top:8px"><table style="width:100%;font-size:13px;text-align:left;border-collapse:collapse"><thead><tr><th style="padding:9px 10px">Entry</th><th>Exit</th><th>Instrument</th><th>Antal</th><th>Entrypris</th><th>Exitpris</th><th>Konto</th><th>Netto USD</th></tr></thead><tbody data-trades></tbody></table></div></details><p style="font-size:12px;color:#94a3b8;margin:14px 0 0">P/L och tider enligt exporten, utan antaganden om tidszon eller extra avgifter. Alla importerade Micro Range-affärer räknas, oavsett konto.</p>';
  panel.prepend(section);section.querySelector('button').onclick=()=>refreshPanel(section);refreshPanel(section);
 }
 function schedule(){if(!queued){queued=true;requestAnimationFrame(mount)}}
 new MutationObserver(schedule).observe(app,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-state']});schedule();
}
  async function loadRemote() {
    const rows = await withRefresh(() => request(`/rest/v1/journal_data?user_id=eq.${encodeURIComponent(userId)}&select=trades,updated_at`, { method: 'GET' }));
    if (!Array.isArray(rows)) throw new Error('Felaktigt svar från databasen');
    if (!rows.length) return null;
    remoteUpdatedAt=rows[0].updated_at;showUpdated();
    if (!Array.isArray(rows[0].trades)) throw new Error('Journalen i databasen har fel format');
    return rows[0].trades;
  }
  async function saveRemote(trades) {
    await withRefresh(() => request('/rest/v1/journal_data?on_conflict=user_id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: userId, trades })
    }));
  }

  // Trading days are stored separately from individual trades.
  // A dated row counts as a trading day even when no trade was taken.
  let tradingDayStats = null;
  let tradingDayMessage = '';
  let tradingDayRenderPending = false;
  function renderTradingDays() {
    if (!booted) return;
    const app = document.getElementById('root');
    if (!app) return;
    const existing = document.getElementById('jorick-trading-days');
    const labels = Array.from(app.querySelectorAll('div,span,p,h2,h3,h4')).filter(
      el => el.children.length === 0 && /^(net p&l|win rate|profit factor)$/i.test((el.textContent || '').trim())
    );
    const net = labels.find(el => /^net p&l$/i.test(el.textContent.trim()));
    if (!net) { if (existing) existing.remove(); return; }
    let grid = net.parentElement;
    while (grid && grid !== app) {
      const t = grid.textContent || '';
      if (/WIN RATE/i.test(t) && /PROFIT FACTOR/i.test(t) && /NET P&L/i.test(t) && grid.children.length >= 3) break;
      grid = grid.parentElement;
    }
    if (!grid || grid === app) return;
    const section = existing || document.createElement('section');
    if (!existing) {
      section.id = 'jorick-trading-days';
      section.setAttribute('aria-label', 'Tradingdagar');
      section.style.cssText = 'margin:20px 0 24px;padding:18px 20px;border:1px solid #272b35;border-radius:14px;background:#090a0e;color:#e5e7eb;font-family:inherit';
      section.innerHTML = '<div style="font-size:13px;color:#a1a1aa;margin-bottom:14px">TRADINGDAGAR · HELA JOURNALEN</div><div id="jorick-day-values" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:14px"></div><div id="jorick-day-note" style="font-size:12px;color:#9ca3af;margin-top:12px"></div>';
    }
    if (section.previousElementSibling !== grid) grid.after(section);
    const values = section.querySelector('#jorick-day-values');
    const note = section.querySelector('#jorick-day-note');
    if (tradingDayStats) {
      const stats = [
        ['Tradingdagar', tradingDayStats.total],
        ['Dagar med trades', tradingDayStats.withTrades],
        ['Dagar utan trades', tradingDayStats.withoutTrades]
      ];
      const html = stats.map(([label, value]) => '<div><div style="font-size:12px;color:#9ca3af">' + label + '</div><div style="font-size:28px;font-weight:650;margin-top:4px">' + value + '</div></div>').join('');
      if (values.innerHTML !== html) values.innerHTML = html;
      note.textContent = 'Alla datum i Google Sheets räknas, även dagar utan affärer. Uppdateras från Supabase ungefär var femte minut.';
    } else {
      if (values.textContent !== 'Hämtar tradingdagar…') values.textContent = 'Hämtar tradingdagar…';
      note.textContent = tradingDayMessage;
    }
  }
  function scheduleTradingDayRender() {
    if (tradingDayRenderPending) return;
    tradingDayRenderPending = true;
    requestAnimationFrame(() => { tradingDayRenderPending = false; renderTradingDays(); });
  }
  async function refreshTradingDays() {
    if (!userId || !booted) return;
    try {
      const rows = await withRefresh(() => request('/rest/v1/trading_days?user_id=eq.' + encodeURIComponent(userId) + '&select=trade_date,has_trade&limit=10000'));
      if (!Array.isArray(rows)) throw new Error('Felaktigt svar');
      const days = new Map();
      for (const row of rows) {
        if (row.trade_date) days.set(row.trade_date, Boolean(row.has_trade));
      }
      const withTrades = Array.from(days.values()).filter(Boolean).length;
      tradingDayStats = { total: days.size, withTrades, withoutTrades: days.size - withTrades };
      tradingDayMessage = '';
    } catch (err) {
      tradingDayMessage = 'Kunde inte hämta tradingdagar: ' + err.message;
    }
    scheduleTradingDayRender();
  }
  const tradingDayObserver = new MutationObserver(scheduleTradingDayRender);
  tradingDayObserver.observe(document.getElementById('root'), { childList: true, subtree: true });
  setInterval(refreshTradingDays, 5 * 60 * 1000);
  setInterval(async()=>{if(!booted||!userId||busy||queued!==null)return;try{const remote=await loadRemote();if(remote!==null&&!busy&&queued===null&&JSON.stringify(remote)!==lastSaved){nativeSet.call(localStorage,key,JSON.stringify(remote));location.reload();}}catch(e){say('Kunde inte hämta senaste journalen: '+e.message,true)}},5*60*1000);

  let queued = null;
  async function flush() {
    if (busy || queued === null) return;
    busy = true;
    const data = queued;
    queued = null;
    say('Sparar journalen i molnet…');
    try {
      await saveRemote(data);
      lastSaved = JSON.stringify(data);
      try{await loadRemote()}catch{}
      say('Journalen synkroniserad ✓');
    } catch (e) {
      queued = queued === null ? data : queued;
      say('Kunde inte synkronisera: ' + e.message + '. Behåll sidan öppen och försök igen.', true);
    } finally { busy = false; if (queued !== null && JSON.stringify(queued) !== JSON.stringify(data)) schedule(); }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 800); }
  function watchLocalStorage() {
    Storage.prototype.setItem = function (k, v) {
      nativeSet.call(this, k, v);
      if (this !== localStorage || k !== key || !userId) return;
      const parsed = safeJSON(v);
      if (!parsed) { say('Felaktigt journalformat – synkronisering avbruten.', true); return; }
      if (parsed.length === 0 && lastSaved && lastSaved !== '[]') {
        say('Tom journal skickas inte till molnet. Befintlig journal är skyddad.', true);
        return;
      }
      if (JSON.stringify(parsed) === lastSaved) return;
      queued = parsed;
      schedule();
    };
    Storage.prototype.removeItem = function (k) { nativeRemove.call(this, k); };
  }
  const form = document.getElementById('sync-login');
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!configured) return;
    const btn = form.querySelector('button');
    btn.disabled = true;
    say('Loggar in…');
    try {
      await login(form.elements.email.value.trim(), form.elements.password.value);
      persistSession(form.elements.remember.checked);
      form.elements.password.value = '';
      say('Hämtar journalen…');
      const remote = await loadRemote();
      const local = safeJSON(localStorage.getItem(key));
      if (remote !== null) {
        nativeSet.call(localStorage, key, JSON.stringify(remote));
        lastSaved = JSON.stringify(remote);
      } else if (local && local.length > 0) {
        // First-time setup: explicit confirmation prevents accidental overwrite of cloud data.
        if (confirm(`Ingen journal finns i molnet ännu. Vill du spara dina ${local.length} lokala affärer där?`)) {
          await saveRemote(local);
          lastSaved = JSON.stringify(local);
        } else {
          nativeSet.call(localStorage, key, '[]');
          lastSaved = '[]';
        }
      } else {
        nativeSet.call(localStorage, key, '[]');
        lastSaved = '[]';
      }
      watchLocalStorage();
      launch();
      say('Journalen synkroniserad ✓');
    } catch (err) { say(err.message, true); access = null; userId = null; refresh = null; clearSession(); }
    finally { btn.disabled = false; }
  });
  document.getElementById('sync-retry').addEventListener('click', () => { if (queued !== null) flush(); else say('Inga väntande ändringar.'); });
  document.getElementById('sync-reload').addEventListener('click', async () => {
    if (queued !== null) return say('Spara väntande ändringar innan du hämtar.', true);
    if (!confirm('Hämta journalen från molnet? Sidan laddas om.')) return;
    try {
      const remote = await loadRemote();
      if (remote !== null) nativeSet.call(localStorage, key, JSON.stringify(remote));
      location.reload();
    } catch (e) { say(e.message, true); }
  });
  document.getElementById('sync-logout').addEventListener('click', () => { if (queued !== null) return say('Spara väntande ändringar innan du loggar ut.', true); clearSession(); access = null; refresh = null; userId = null; location.reload(); });
  async function restoreSession() {
    const saved = storedSession();
    if (!saved?.refresh || !saved?.userId) return;
    refresh = saved.refresh;
    userId = saved.userId;
    // Upgrade previous tab-only sessions to persistent sessions on this device.
    if (sessionStorage.getItem(sessionKey) && !localStorage.getItem(sessionKey)) persistSession(true);
    try {
      say('Återställer inloggningen…');
      await refreshToken();
      const remote = await loadRemote();
      if (remote !== null) {
        nativeSet.call(localStorage, key, JSON.stringify(remote));
        lastSaved = JSON.stringify(remote);
      } else {
        nativeSet.call(localStorage, key, '[]');
        lastSaved = '[]';
      }
      watchLocalStorage();
      launch();
      say('Journalen synkroniserad ✓');
    } catch (err) {
      clearSession(); access = null; refresh = null; userId = null;
      say('Logga in igen. ' + err.message, true);
    }
  }
  if (configured) restoreSession();
  if (!configured) say('Ange Supabase URL och publishable/anon key i sync-config.js.', true);
  else say('Logga in med din Supabase-användare.');
})();
