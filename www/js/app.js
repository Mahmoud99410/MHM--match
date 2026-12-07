// MHM Match — main app
(function () {
  'use strict';
  const C = window.MHMCore, N = window.MHMNames, L = window.MHMLeagues, CH = window.MHMChannels;
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugin = name => { try { return (Cap && ((Cap.Plugins && Cap.Plugins[name]) || (Cap.registerPlugin ? Cap.registerPlugin(name) : null))) || null; } catch (e) { return null; } };
  const LN = plugin('LocalNotifications'), Http = plugin('CapacitorHttp'), AppP = plugin('App'),
    Browser = plugin('Browser'), Share = plugin('Share'), Haptics = plugin('Haptics');

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
  const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';
  const LOCALE = 'ar-JO-u-nu-latn';

  // ------------------------------------------------------------------ storage
  const store = {
    get(k, d) { try { const v = localStorage.getItem('mhm.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('mhm.' + k, JSON.stringify(v)); } catch (e) { } },
  };
  const DEFAULTS = { resultDays: 3, offsets: [1440, 60, 0], repeatCount: 3, repeatEvery: 5, mode: 'both', horizon: 60, theme: 'dark', leagueChannels: {}, quiet: { on: false, from: '01:00', to: '07:00' } };
  const S = {
    favs: store.get('favs', []),
    settings: Object.assign({}, DEFAULTS, store.get('settings', {})),
    matches: store.get('matches', []),
    tv: store.get('tv', {}),
    muted: store.get('muted', {}),
    lastRefresh: store.get('lastRefresh', 0),
    teamNext: store.get('teamNext', {}),
    results: store.get('results', []),
    leagueFilter: 'all',
    favSeg: 'club', addSeg: 'club',
    refreshing: false,
    sizeOpen: true,
  };
  const save = () => { store.set('favs', S.favs); store.set('settings', S.settings); store.set('matches', S.matches); store.set('tv', S.tv); store.set('muted', S.muted); store.set('lastRefresh', S.lastRefresh); store.set('teamNext', S.teamNext); store.set('results', S.results); };
  const favIds = () => new Set(S.favs.map(f => f.id));
  const favById = id => S.favs.find(f => f.id === id);

  // ------------------------------------------------------------------ http
  async function http(url, asText) {
    if (isNative && Http && Http.request) {
      const r = await Http.request({ method: 'GET', url, headers: { 'User-Agent': UA, 'Accept-Language': 'ar,en;q=0.8' }, responseType: asText ? 'text' : 'json', connectTimeout: 15000, readTimeout: 20000 });
      if (r.status >= 400) throw new Error('HTTP ' + r.status);
      let d = r.data;
      if (!asText && typeof d === 'string') d = JSON.parse(d);
      return d;
    }
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return asText ? r.text() : r.json();
  }
  async function pool(items, n, fn) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = null; } }
    }));
    return out;
  }

  // ------------------------------------------------------------------ teams search / lists
  function teamFromSearch(c) {
    const m = /t:(\d+)/.exec(c.uid || '');
    if (!m) return null;
    return { id: m[1], name: c.displayName, logo: (c.image && c.image.default) || '', sub: c.subtitle || '', league: c.defaultLeagueSlug || '', women: /women/i.test(c.subtitle || '') };
  }
  async function searchTeams(q) {
    q = q.trim(); if (!q) return [];
    const queries = N.isArabic(q) ? N.englishForArabic(q) : [q];
    if (!queries.length) queries.push(q);
    const res = await pool(queries.slice(0, 4), 4, qq => http(`https://site.web.api.espn.com/apis/search/v2?query=${encodeURIComponent(qq)}&limit=12&type=team&sport=soccer`));
    const seen = new Set(), out = [];
    for (const r of res) {
      if (!r || !r.results) continue;
      for (const grp of r.results) for (const c of (grp.contents || [])) {
        if (c.sport && c.sport !== 'soccer') continue;
        const t = teamFromSearch(c); if (!t || seen.has(t.id)) continue;
        seen.add(t.id); out.push(t);
      }
    }
    return out.sort((a, b) => (a.women - b.women));
  }
  const leagueTeamsCache = {};
  async function leagueTeams(slug) {
    if (leagueTeamsCache[slug]) return leagueTeamsCache[slug];
    const d = await http(`${ESPN}/${slug}/teams?limit=400`);
    const teams = (((d.sports || [])[0] || {}).leagues || [])[0];
    const list = ((teams && teams.teams) || []).map(x => x.team).map(t => ({ id: String(t.id), name: t.displayName, logo: (t.logos && t.logos[0] && t.logos[0].href) || '', league: slug }))
      .sort((a, b) => (N.arabicName(a.name) || a.name).localeCompare(N.arabicName(b.name) || b.name, 'ar'));
    leagueTeamsCache[slug] = list;
    return list;
  }

  // ------------------------------------------------------------------ fixtures
  const ymd = d => d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  async function teamSchedule(team) {
    const slugs = ['all'].concat((team.leagues || []).filter(Boolean));
    const urls = Array.from(new Set(slugs)).map(slug => `${ESPN}/${slug}/teams/${team.id}/schedule?fixture=true`);
    urls.push(`${ESPN}/all/teams/${team.id}/schedule`);   // played matches (for the results section)
    const lists = await pool(urls, 3, async url => {
      const d = await http(url);
      return (d.events || []).map(e => C.parseEspnEvent(e)).filter(Boolean);
    });
    return lists.filter(Boolean).flat();
  }
  async function scanTournaments() {
    const kinds = new Set(S.favs.map(f => f.kind));
    const slugs = new Set(L.LEAGUES.filter(l => l.scan && kinds.has(l.type)).map(l => l.slug));
    for (const f of S.favs) for (const s of (f.leagues || [])) if (s) slugs.add(s);
    const from = new Date(Date.now() - Math.max(1, Math.min(14, S.settings.resultDays || 3)) * 86400000), to = new Date(Date.now() + S.settings.horizon * 86400000);
    const lists = await pool(Array.from(slugs), 6, async slug => {
      const d = await http(`${ESPN}/${slug}/scoreboard?dates=${ymd(from)}-${ymd(to)}&limit=500`);
      const lg = (d.leagues && d.leagues[0]) || { slug };
      return (d.events || []).map(e => C.parseEspnEvent(e, { slug: lg.slug || slug, name: lg.name })).filter(Boolean);
    });
    return lists.filter(Boolean).flat();
  }

  async function refresh(manual) {
    if (S.refreshing) return;
    if (!S.favs.length) { render(); if (manual) toast('أضف فرقك المفضلة أولاً ⭐'); return; }
    S.refreshing = true; $('#btnRefresh').classList.add('spin'); setUpdateText('جاري التحديث…'); renderHome();
    try {
      const ids = favIds();
      const per = await pool(S.favs, 4, teamSchedule);
      const scan = (S.settings.mode === 'both' || S.favs.length > 1) ? await scanTournaments() : [];
      const all = C.mergeMatches(per.filter(Boolean).concat([scan]));
      const now = Date.now(), until = now + S.settings.horizon * 86400000;
      const mine = all.filter(m => C.isWanted(m, ids, S.settings.mode));
      addResults(mine.filter(m => m.status.state === 'post'));
      const wanted = mine.filter(m => new Date(m.date).getTime() < until && !C.isFinished(m, now));
      const gone = S.matches.filter(o => !wanted.some(w => w.id === o.id));
      S.matches = wanted;
      await clearReminders(gone.concat(wanted.filter(m => C.isFinished(m, now))));
      // each favourite's own next match (for the favourites strip)
      S.teamNext = {};
      S.favs.forEach((f, k) => {
        const n = C.mergeMatches([per[k] || []]).find(m => m.status.state !== 'post' && new Date(m.date).getTime() > now - 2 * 3600000);
        if (n) S.teamNext[f.id] = n;
      });
      S.lastRefresh = Date.now();
      save(); render();
      loadGoals();
      await enrichTv(wanted);
      render();
      await scheduleAll();
      if (manual) toast(wanted.length ? `تم التحديث ✅ — ${wanted.length} مباراة` : 'تم التحديث — لا توجد مباريات قادمة بين فرقك المفضلة حالياً');
    } catch (e) {
      console.error(e);
      toast('تعذر التحديث — تأكد من الاتصال بالإنترنت');
    } finally {
      S.refreshing = false; $('#btnRefresh').classList.remove('spin'); setUpdateText();
    }
  }

  // ------------------------------------------------------------------ TV channel + commentator (FilGoal / Yallakora)
  function arNamesFor(team) {
    const f = favById(team.id);
    const names = [];
    if (f && f.ar) names.push(f.ar);
    for (const a of N.arabicNames(team.name)) if (!names.includes(a)) names.push(a);
    return names;
  }
  async function tvFor(m, force) {
    const old = S.tv[m.id];
    if (!force && old && Date.now() - old.at < 6 * 3600000 && (old.channel || Date.now() - old.at < 2 * 3600000)) return old;
    const homeAr = arNamesFor(m.home), awayAr = arNamesFor(m.away);
    const res = { channel: '', commentator: '', src: '', url: '', at: Date.now() };
    if (!homeAr.length || !awayAr.length) { res.noNames = true; S.tv[m.id] = res; return res; }
    const p = C.partsInTz(m.date, 'Africa/Cairo');
    const hhmm = p.hh + ':' + p.mm;
    // 1) FilGoal (channel + commentator)
    try {
      const date = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
      const list = C.parseFilgoalList(await http(`https://www.filgoal.com/matches/?date=${date}`, true));
      const hit = C.findSourceMatch(list, homeAr, awayAr, hhmm);
      if (hit) {
        res.url = hit.url; res.src = 'FilGoal';
        const info = C.parseFilgoalMatch(await http(hit.url, true));
        res.channel = info.channel; res.commentator = info.commentator;
      }
    } catch (e) { console.warn('filgoal', e); }
    // 2) Yallakora (channel) if still missing
    if (!res.channel) {
      try {
        const list = C.parseYallakoraList(await http(`https://www.yallakora.com/match-center?date=${p.m}/${p.d}/${p.y}`, true));
        const hit = C.findSourceMatch(list, homeAr, awayAr, hhmm);
        if (hit) { res.channel = hit.channel; if (!res.url) { res.url = hit.url; res.src = 'يلاكورة'; } }
      } catch (e) { console.warn('yallakora', e); }
    }
    S.tv[m.id] = res;
    return res;
  }
  async function enrichTv(matches) {
    const soon = matches.filter(m => new Date(m.date).getTime() - Date.now() < 8 * 86400000);
    await pool(soon, 3, m => tvFor(m));
    // drop stale entries
    const keep = new Set(S.matches.map(m => m.id));
    for (const k of Object.keys(S.tv)) if (!keep.has(k)) delete S.tv[k];
    save();
  }

  // ------------------------------------------------------------------ notifications
  async function ensureChannel() {
    if (!isNative || !LN) return;
    try {
      await LN.createChannel({ id: 'matches', name: 'تذكير المباريات', description: 'تنبيهات قبل وعند بدء مباريات فرقك المفضلة', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#22c55e' });
    } catch (e) { }
  }
  async function checkPerms() {
    if (!isNative || !LN) { $('#permStatus').textContent = 'التنبيهات تعمل داخل تطبيق الأندرويد فقط.'; return; }
    try {
      let p = await LN.checkPermissions();
      if (p.display !== 'granted') p = await LN.requestPermissions();
      let exact = 'granted';
      try { const e = await LN.checkExactNotificationSetting(); exact = e.exact_alarm; } catch (e) { }
      const ok = p.display === 'granted';
      $('#permStatus').innerHTML = (ok ? '✅ الإشعارات مسموحة' : '❌ الإشعارات غير مسموحة — فعّلها من إعدادات الهاتف') + '<br>' +
        (exact === 'granted' ? '✅ التنبيه في الوقت الدقيق مفعّل' : '⚠️ التنبيه في الوقت الدقيق غير مفعّل — قد يتأخر التنبيه بضع دقائق');
      $('#btnExact').classList.toggle('hidden', exact === 'granted');
      showBanner(!ok ? 'الإشعارات مغلقة، لن تصلك التذكيرات.' : exact !== 'granted' ? 'فعّل «المنبهات والتذكيرات» ليصلك التنبيه في وقته بالضبط.' : '', exact !== 'granted' && ok);
    } catch (e) { console.warn(e); }
  }
  function showBanner(text, exactBtn) {
    const b = $('#banner');
    if (!text) { b.classList.add('hidden'); return; }
    b.innerHTML = esc(text) + (exactBtn ? ' <button class="small" id="bnExact">تفعيل</button>' : '');
    b.classList.remove('hidden');
    const x = $('#bnExact'); if (x) x.onclick = openExact;
  }
  async function openExact() { try { await LN.changeExactNotificationSetting(); } catch (e) { } setTimeout(checkPerms, 1500); }

  function teamAr(t) { const f = favById(t.id); return (f && f.ar) || N.arabicName(t.name) || t.name; }
  function leagueName(m) { return L.leagueAr(m.league.slug, m.league.name); }
  function tvLine(m) {
    const c = chan(m), parts = [];
    if (c.ar) parts.push('📺 ' + c.ar);
    if (c.comm) parts.push('🎙️ ' + c.comm);
    if (c.amos) parts.push('🛰️ عاموس: ' + c.amos);
    return parts.join('  •  ');
  }

  // ---- delete reminders of finished matches (pending + already shown in the notification shade)
  function allIdsFor(m) {
    const offs = new Set((S.settings.offsets || []).concat(OFFSETS.map(o => o[0])));
    for (let i = 1; i <= 10; i++) for (const e of [1, 2, 5, 10, 15]) offs.add(-i * e);
    return Array.from(offs).map(o => C.notifId(m.id, o));
  }
  async function clearReminders(ms) {
    if (!ms || !ms.length) return;
    for (const m of ms) delete S.muted[m.id];
    if (!isNative || !LN) return;
    const ids = new Set(ms.flatMap(allIdsFor));
    try {
      const pend = await LN.getPending();
      const p = (pend.notifications || []).filter(n => ids.has(n.id) || (n.extra && ms.some(m => m.id === n.extra.matchId)));
      if (p.length) await LN.cancel({ notifications: p.map(n => ({ id: n.id })) });
    } catch (e) { }
    try {
      const del = await LN.getDeliveredNotifications();
      const d = (del.notifications || []).filter(n => ids.has(n.id));
      if (d.length) await LN.removeDeliveredNotifications({ notifications: d });
    } catch (e) { }
  }
  const cleared = new Set();
  async function purgeFinished() {
    const now = Date.now();
    const done = S.matches.filter(m => C.isFinished(m, now));
    const fresh = done.filter(m => !cleared.has(m.id));
    if (fresh.length) { fresh.forEach(m => cleared.add(m.id)); await clearReminders(fresh); }
    const pruned = pruneResults();
    if (!done.length && !pruned) return;
    addResults(done.filter(m => m.status.state === 'post'));
    S.matches = S.matches.filter(m => !done.includes(m));
    save(); renderHome();
  }
  // ---- results of favourites (kept for the number of days chosen in Settings)
  function pruneResults() {
    const keep = Date.now() - (S.settings.resultDays || 3) * 86400000;
    const n = S.results.length;
    S.results = S.results.filter(r => new Date(r.date).getTime() > keep);
    return n !== S.results.length;
  }
  function addResults(list) {
    for (const m of list) {
      if (m.home.score == null || m.home.score === '' || m.away.score == null) continue;
      const i = S.results.findIndex(r => r.id === m.id);
      if (i >= 0) S.results[i] = Object.assign({}, S.results[i], m, { goals: m.goals || S.results[i].goals });
      else S.results.push(m);
    }
    pruneResults();
    S.results.sort((a, b) => new Date(b.date) - new Date(a.date));
  }
  // goal scorers for results that don't have them yet (a few per app-open, no repeated polling)
  async function loadGoals() {
    const need = S.results.filter(r => !r.goals).slice(0, 6);
    if (!need.length) return;
    await pool(need, 3, async r => { try { await fetchSummary(r); } catch (e) { r.goals = r.goals || []; } });
    save(); renderResults();
  }
  function activeReminderCount() {
    let n = 0;
    for (const m of S.matches) if (!S.muted[m.id] && m.status.state === 'pre') n += C.reminderPlan(m, S.settings).length;
    return n;
  }

  async function scheduleAll() {
    if (!isNative || !LN) return;
    try {
      const pend = await LN.getPending();
      if (pend.notifications && pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map(n => ({ id: n.id })) });
      const list = [];
      for (const m of S.matches) {
        if (S.muted[m.id] || m.status.state !== 'pre') continue;
        const title0 = `${teamAr(m.home)} × ${teamAr(m.away)}`;
        const tl = tvLine(m);
        const time = fmtTime(m.date);
        for (const r of C.reminderPlan(m, S.settings)) {
          const when = r.kind === 'before' ? `تبدأ ${C.offsetLabel(r.off)} — الساعة ${time} بتوقيت الأردن` : r.kind === 'start' ? 'انطلقت المباراة الآن! ⚽' : `المباراة جارية — ${C.offsetLabel(r.off)}`;
          list.push({
            id: C.notifId(m.id, r.off), channelId: 'matches', smallIcon: 'ic_stat_notify', iconColor: '#22c55e',
            title: (r.kind === 'before' ? '⏰ ' : '⚽ ') + title0,
            body: when + (tl ? '\n' + tl : ''),
            largeBody: `${when}\n🏆 ${leagueName(m)}\n🗓️ ${fmtDate(m.date)} — ${time}${tl ? '\n' + tl : ''}`,
            summaryText: leagueName(m),
            schedule: { at: new Date(r.at), allowWhileIdle: true },
            extra: { matchId: m.id },
          });
        }
      }
      list.sort((a, b) => a.schedule.at - b.schedule.at);
      const capped = list.slice(0, 400);
      for (let i = 0; i < capped.length; i += 50) await LN.schedule({ notifications: capped.slice(i, i + 50) });
    } catch (e) { console.warn('schedule', e); }
  }

  // ------------------------------------------------------------------ formatting (always Jordan time)
  const TZ = 'Asia/Amman';
  const fmtTime = iso => new Date(iso).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit', timeZone: TZ });
  const fmtDate = iso => new Date(iso).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });
  const fmtDay = iso => new Date(iso).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });

  // ---- team logos: ESPN logo → ESPN logo by id → coloured initials badge (never a blank)
  function hue(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
  function badgeSrc(name) {
    const words = String(name || '?').replace(/^(al|fc|cf|ac|as|sc|afc)\s+/i, '').split(/\s+/).filter(Boolean);
    const ini = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2)).toUpperCase();
    const h = hue(name);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},70%,48%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360},70%,28%)"/></linearGradient></defs><path d="M50 4 L90 18 V50 C90 74 72 90 50 97 C28 90 10 74 10 50 V18 Z" fill="url(#g)" stroke="#fff" stroke-opacity=".7" stroke-width="3"/><text x="50" y="60" font-family="Arial" font-weight="bold" font-size="30" fill="#fff" text-anchor="middle">${ini.replace(/[<&]/g, '')}</text></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  window.logoErr = img => {
    const step = +(img.dataset.step || 0);
    img.dataset.step = step + 1;
    if (step === 0 && img.dataset.id && !/espncdn\.com\/i\/teamlogos\/soccer\/500\/\d+\.png/.test(img.src)) img.src = `https://a.espncdn.com/i/teamlogos/soccer/500/${img.dataset.id}.png`;
    else { img.onerror = null; img.src = badgeSrc(img.dataset.n); }
  };
  function logoImg(t, cls) {
    const src = t.logo || (t.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${t.id}.png` : badgeSrc(t.name));
    return `<img class="${cls || 'logo'}" src="${esc(src)}" data-n="${esc(t.name || '')}" data-id="${esc(t.id || '')}" alt="" loading="lazy" onerror="logoErr(this)">`;
  }
  function daysTag(iso) {
    const d = C.daysLeft(iso);
    if (d <= 0) return 'اليوم'; if (d === 1) return 'غداً'; if (d === 2) return 'بعد يومين';
    return `باقي ${d} ${d <= 10 ? 'أيام' : 'يوماً'}`;
  }
  function setUpdateText(t) {
    $('#lastUpdate').textContent = t || (S.lastRefresh ? 'آخر تحديث: ' + new Date(S.lastRefresh).toLocaleString(LOCALE, { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }) : 'لم يتم التحديث بعد');
  }

  // ------------------------------------------------------------------ rendering: home
  let clockTimer = null;
  function render() { renderHome(); renderFavs(); }
  const KEEP_RESULT_MS = 4 * 3600000;   // finished matches stay as "result" this long after kick-off… then vanish
  function renderHome() {
    const ms = S.matches.slice().sort((a, b) => new Date(a.date) - new Date(b.date));
    const leagues = Array.from(new Set(ms.map(m => m.league.slug)));
    if (S.leagueFilter !== 'all' && !leagues.includes(S.leagueFilter)) S.leagueFilter = 'all';
    $('#leagueChips').innerHTML = ms.length > 1 && leagues.length > 1 ? [`<button class="chip ${S.leagueFilter === 'all' ? 'on' : ''}" data-l="all">الكل (${ms.length})</button>`]
      .concat(leagues.map(l => `<button class="chip ${S.leagueFilter === l ? 'on' : ''}" data-l="${esc(l)}">${esc(L.leagueAr(l, (ms.find(m => m.league.slug === l) || {}).league.name))}</button>`)).join('') : '';
    const shown = ms.filter(m => S.leagueFilter === 'all' || m.league.slug === S.leagueFilter);
    renderStats();
    renderFavStrip();
    renderSizeBar();
    renderResults();
    if (!S.favs.length || S.favs.length < 2 && S.settings.mode === 'both') {
      $('#hero').innerHTML = '';
      $('#matchList').innerHTML = `<div class="empty"><img src="img/ball.svg" alt=""><h3>${S.favs.length ? 'أضف فريقاً آخر على الأقل' : 'ابدأ بإضافة فرقك المفضلة'}</h3>
        <p>يذكّرك التطبيق عندما يلعب فريقان من مفضلتك ضد بعض — مثل الأردن والسعودية، أو ريال مدريد وبرشلونة.</p>
        <button class="btn" data-quick="1">🔍 ابحث عن فريق</button></div>`;
      return;
    }
    if (!ms.length && S.refreshing) { $('#hero').innerHTML = ''; $('#matchList').innerHTML = skeleton(); return; }
    const live = ms.filter(m => m.status.state === 'in');
    const next = live[0] || ms.find(m => m.status.state === 'pre');
    $('#hero').innerHTML = next ? heroHtml(next) : '';
    if (!shown.length) {
      $('#matchList').innerHTML = `<div class="empty"><img src="img/ball.svg" alt=""><h3>لا توجد مباريات قادمة بين فرقك المفضلة</h3>
        <p>خلال الـ ${S.settings.horizon} يوماً القادمة. سنضيفها تلقائياً بمجرد الإعلان عنها.</p><button class="btn ghost" id="emptyRefresh">🔄 تحديث الآن</button></div>`;
      const b = $('#emptyRefresh'); if (b) b.onclick = () => refresh(true);
    } else {
      let html = '', lastDay = '';
      shown.forEach((m, i) => {
        const day = m.status.state === 'in' ? '🔴 مباشر الآن' : m.status.state === 'post' ? '🏁 انتهت مؤخراً' : fmtDay(m.date);
        if (day !== lastDay) { html += `<div class="day-h">${esc(day)}</div>`; lastDay = day; }
        html += cardHtml(m, i);
      });
      $('#matchList').innerHTML = html;
    }
    startClock(next);
  }
  const SIZES = [['xs', 'صغيرة جداً'], ['s', 'صغيرة'], ['m', 'متوسطة'], ['l', 'كبيرة']];
  function sizeRows() {
    const row = (label, attr, cur) => `<div class="size-row"><span>${label}</span>` + SIZES.map(([k, t]) => `<button class="${k === cur ? 'on' : ''}" ${attr}="${k}">${t}</button>`).join('') + `</div>`;
    return row('⭐ المباراة القادمة', 'data-hsize', S.settings.heroSize || 's') + row('📋 بقية المباريات', 'data-size', S.settings.cardSize || 'm');
  }
  function renderSizeBar() {
    const show = S.matches.length > 0;
    $('#sizeBar').innerHTML = '';   // size controls live in Settings only
    $('#matchList').className = 'size-' + (S.settings.cardSize || 'm');
    const ss = $('#sizeSettings'); if (ss) ss.innerHTML = sizeRows();
  }
  function greeting() {
    const h = +new Date().toLocaleString('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ });
    return h < 12 ? 'صباح الخير ☀️' : h < 18 ? 'مساء الخير 🌤️' : 'مساء الخير 🌙';
  }
  function renderStats() {
    const el = $('#stats'); if (!el) return;
    const today = S.matches.filter(m => C.daysLeft(m.date) === 0 && m.status.state !== 'post').length;
    const live = S.matches.filter(m => m.status.state === 'in').length;
    el.innerHTML = `<div class="greet"><b>${greeting()}</b><span>${live ? `🔴 ${live} ${live === 1 ? 'مباراة' : 'مباريات'} مباشرة الآن` : today ? `لديك ${today} ${today === 1 ? 'مباراة' : 'مباريات'} اليوم ⚽` : 'جاهزون لتذكيرك بكل مباراة مهمة'}</span></div>
      <div class="stats">
        <div class="stat"><b>${S.favs.length}</b><small>فريق مفضل</small></div>
        <div class="stat"><b>${S.matches.filter(m => m.status.state !== 'post').length}</b><small>مباراة قادمة</small></div>
        <div class="stat"><b>${activeReminderCount()}</b><small>تذكير مجدول</small></div>
      </div>`;
  }
  // favourites strip under the matches: each team + its own next match
  function renderFavStrip() {
    const el = $('#favStrip'); if (!el) return;
    if (!S.favs.length) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="day-h">⭐ فرقي المفضلة ومبارياتها القادمة</div><div class="fav-grid">` + S.favs.map((f, i) => {
      const n = S.teamNext[f.id];
      const other = n ? (n.home.id === f.id ? n.away : n.home) : null;
      return `<div class="fav-card" data-fix="${esc(f.id)}" style="animation-delay:${i * 40}ms">${logoImg(f, 'fav-logo')}<b>${esc(f.ar || f.name)}</b>
        ${n ? `<small>ضد ${esc(teamAr(other))}</small><small>${esc(fmtDay(n.date))} • ${esc(fmtTime(n.date))}</small><span class="tag days">${esc(daysTag(n.date))}</span>` : '<small class="hint">لا مباريات معلنة</small>'}</div>`;
    }).join('') + `</div>`;
  }
  function skeleton() {
    return Array.from({ length: 3 }, () => `<div class="mcard skel"><div class="sk sk-line"></div><div class="m-row"><div class="sk sk-circle"></div><div class="sk sk-line short"></div><div class="sk sk-circle"></div></div></div>`).join('');
  }
  // channels for a match: exact Arabic channel (scraped) or the competition default, + Amos 4°W channel
  function chan(m) {
    const tv = S.tv[m.id] || {}, def = CH.defaultsFor(m.league.slug);
    const user = S.settings.leagueChannels[m.league.slug];
    return { ar: tv.channel || def.ar || '', exact: !!tv.channel, comm: tv.commentator || '', amos: user || def.il || '' };
  }
  function chanTags(m, cls) {
    const c = chan(m), t = cls || 'tag';
    return (c.ar ? `<span class="${t} tv ${c.exact ? 'exact' : ''}">📺 ${esc(c.ar)}</span>` : '') +
      (c.comm ? `<span class="${t}">🎙️ ${esc(c.comm)}</span>` : '') +
      (c.amos ? `<span class="${t} amos">🛰️ عاموس: ${esc(c.amos)}</span>` : '');
  }
  // RTL layout: home team is on the right, so the right-hand number must be the home score
  const scoreTxt = m => `<span dir="ltr">${esc(m.away.score)} - ${esc(m.home.score)}</span>`;
  function liveLine(m) {
    const st = C.statusAr(m.status);
    const clock = /استراحة/.test(st) ? '' : (m.status.clock || '');
    return st + (clock && m.status.state === 'in' ? ` • ${clock}` : '');
  }
  function goalsHtml(m) {
    const g = m.goals || []; if (!g.length) return '';
    const side = id => g.filter(x => x.teamId === id).map(x => `<span>⚽ ${esc(x.who)} ${esc(x.clock)}${x.pen ? ' (ج)' : ''}${x.own ? ' (ع)' : ''}</span>`).join('');
    return `<div class="goals"><div>${side(m.home.id)}</div><div>${side(m.away.id)}</div></div>`;
  }
  function resultCardHtml(m, i) {
    const h = +m.home.score, a = +m.away.score;
    const res = h === a ? '🤝 تعادل' : `🏆 فاز ${esc(teamAr(h > a ? m.home : m.away))}`;
    return `<div class="mcard is-post rcard" data-m="${esc(m.id)}" style="animation-delay:${Math.min(i, 10) * 50}ms">
      <div class="m-league"><span>🏆 ${esc(leagueName(m))}</span><span>${esc(fmtDay(m.date))}</span></div>
      <div class="m-row">
        <div class="m-team ${h > a ? 'win' : h < a ? 'lose' : ''}">${logoImg(m.home)}<div>${esc(teamAr(m.home))}</div></div>
        <div class="m-mid"><b class="score">${scoreTxt(m)}</b><span>انتهت</span></div>
        <div class="m-team ${a > h ? 'win' : a < h ? 'lose' : ''}">${logoImg(m.away)}<div>${esc(teamAr(m.away))}</div></div>
      </div>
      ${goalsHtml(m)}
      <div class="m-foot"><span class="tag result ${h === a ? 'draw' : ''}">${res}</span><span class="tag">⚽ ${h + a === 0 ? 'بدون أهداف' : h + a === 1 ? 'هدف واحد' : h + a === 2 ? 'هدفان' : (h + a) + (h + a <= 10 ? ' أهداف' : ' هدفاً')}</span></div>
    </div>`;
  }
  function renderResults() {
    const el = $('#results'); if (!el) return;
    pruneResults();
    const list = S.results;
    el.className = 'size-' + (S.settings.cardSize || 'm');
    const d = S.settings.resultDays;
    $('#resHint').textContent = `مباريات فرقك المفضلة التي انتهت خلال آخر ${d === 1 ? 'يوم' : d === 2 ? 'يومين' : d + ' أيام'} — يمكنك تغيير المدة من الإعدادات.`;
    const b = $('#resBadge'); b.textContent = list.length; b.classList.toggle('hidden', !list.length);
    if (!list.length) { el.innerHTML = `<div class="empty"><img src="img/ball.svg" alt=""><h3>لا توجد نتائج حالياً</h3><p>عندما تنتهي مباراة بين فرقك المفضلة تظهر نتيجتها هنا.</p></div>`; return; }
    let html = '', last = '';
    list.forEach((m, i) => { const day = fmtDay(m.date); if (day !== last) { html += `<div class="day-h">${esc(day)}</div>`; last = day; } html += resultCardHtml(m, i); });
    el.innerHTML = html;
  }
  function heroHtml(m) {
    const live = m.status.state === 'in';
    const hs = S.settings.heroSize || 's';
    if (hs === 'xs') return `<div class="hero hero-xs ${live ? 'is-live' : ''}" data-m="${esc(m.id)}">
      <div class="hx-row"><span class="hx-label">${live ? '● ' + esc(liveLine(m)) : '⭐ القادمة'}</span>
        <span class="hx-team">${logoImg(m.home)}${esc(teamAr(m.home))}</span><b class="hx-mid">${live ? scoreTxt(m) : esc(fmtTime(m.date))}</b><span class="hx-team">${esc(teamAr(m.away))}${logoImg(m.away)}</span></div>
      <div class="hx-when">🗓️ ${esc(fmtDay(m.date))}${live ? '' : ` • ⏳ <span id="cd-txt">${esc(C.countdownAr(new Date(m.date) - Date.now()))}</span>`}${chan(m).ar ? ' • 📺 ' + esc(chan(m).ar) : ''}</div>
    </div>`;
    return `<div class="hero hero-${hs} ${live ? 'is-live' : ''}" data-m="${esc(m.id)}">
      <div class="hero-top"><span>🏆 ${esc(leagueName(m))}</span><span>${live ? '<span class="pill live">● ' + esc(liveLine(m)) + '</span>' : 'المباراة القادمة'}</span></div>
      <div class="hero-teams">
        <div class="hero-team">${logoImg(m.home)}<div>${esc(teamAr(m.home))}</div></div>
        <div class="vs ${live ? 'score' : ''}">${live ? scoreTxt(m) : 'VS'}</div>
        <div class="hero-team">${logoImg(m.away)}<div>${esc(teamAr(m.away))}</div></div>
      </div>
      ${live ? '' : `<div class="clock" id="clock"><div><b id="cd-d">0</b><small>يوم</small></div><div><b id="cd-h">0</b><small>ساعة</small></div><div><b id="cd-m">0</b><small>دقيقة</small></div></div>`}
      <div class="hero-meta"><span class="pill">🗓️ ${esc(fmtDate(m.date))}</span><span class="pill">🕒 ${esc(fmtTime(m.date))} بتوقيت الأردن</span>${chanTags(m, 'pill')}</div>
    </div>`;
  }
  function cardHtml(m, i) {
    const live = m.status.state === 'in', post = m.status.state === 'post';
    const c = chan(m);
    const mid = live || post ? `<b class="score">${scoreTxt(m)}</b><span class="${live ? 'live-txt' : ''}">${esc(liveLine(m))}</span>`
      : `<b>${esc(fmtTime(m.date))}</b><span>بتوقيت الأردن</span>`;
    return `<div class="mcard ${S.muted[m.id] ? 'muted' : ''} ${live ? 'is-live' : ''} ${post ? 'is-post' : ''}" data-m="${esc(m.id)}" style="animation-delay:${Math.min(i, 10) * 60}ms">
      ${post ? '' : `<button class="bell" data-bell="${esc(m.id)}" title="التذكير">${S.muted[m.id] ? '🔕' : '🔔'}</button>`}
      <div class="m-league"><span>🏆 ${esc(leagueName(m))}${m.stage && !/regular|season/i.test(m.stage) ? ' • ' + esc(m.stage) : ''}</span></div>
      <div class="m-row">
        <div class="m-team">${logoImg(m.home)}<div>${esc(teamAr(m.home))}</div></div>
        <div class="m-mid">${mid}</div>
        <div class="m-team">${logoImg(m.away)}<div>${esc(teamAr(m.away))}</div></div>
      </div>
      ${live ? goalsHtml(m) : ''}
      ${!post ? `<div class="m-when"><span>🗓️ ${esc(fmtDay(m.date))}</span><span>🕒 ${esc(fmtTime(m.date))}</span>${live ? '' : `<span class="left">⏳ ${esc(C.countdownAr(new Date(m.date) - Date.now()))}</span>`}</div>` : ''}
      ${!live && !post ? `<div class="prog"><i style="width:${Math.max(4, Math.min(100, 100 - (new Date(m.date) - Date.now()) / (7 * 864000)))}%"></i></div>` : ''}
      <div class="m-foot">
        ${live ? '<span class="tag live">● مباشر</span>' : post ? '<span class="tag">🏁 النتيجة النهائية — سيُحذف قريباً</span>' : ''}
        ${post ? '' : chanTags(m)}
        ${!c.ar && !c.amos && !post ? '<span class="tag">📺 القناة تُعلن قبل المباراة</span>' : ''}
      </div>
    </div>`;
  }
  function startClock(m) {
    clearInterval(clockTimer);
    if (!m || m.status.state !== 'pre') return;
    const tick = () => {
      const ms = new Date(m.date).getTime() - Date.now();
      if ($('#cd-txt')) { $('#cd-txt').textContent = C.countdownAr(ms); if (ms <= 0) { clearInterval(clockTimer); liveTick(true); } return; }
      if (!$('#cd-d')) return clearInterval(clockTimer);
      if (ms <= 0) { clearInterval(clockTimer); liveTick(true); return; }
      const s = Math.floor(ms / 1000);
      setDigit('#cd-d', Math.floor(s / 86400));
      setDigit('#cd-h', String(Math.floor(s % 86400 / 3600)).padStart(2, '0'));
      setDigit('#cd-m', String(Math.floor(s % 3600 / 60)).padStart(2, '0'));
    };
    tick(); clockTimer = setInterval(tick, 15000);
  }
  function setDigit(sel, v) { const el = $(sel); if (!el) return; v = String(v); if (el.textContent !== v) { el.textContent = v; el.classList.remove('flip'); void el.offsetWidth; el.classList.add('flip'); } }

  // ------------------------------------------------------------------ live scores (light polling of ESPN summaries)
  const summaryCache = {};
  async function fetchSummary(m) {
    const d = await http(`${ESPN}/${m.league.slug || 'all'}/summary?event=${m.id}`);
    const s = C.parseSummary(d);
    summaryCache[m.id] = { at: Date.now(), s };
    if (s.status) m.status = Object.assign({}, m.status, s.status);
    if (s.home && s.home.id === m.home.id) m.home.score = s.home.score;
    if (s.away && s.away.id === m.away.id) m.away.score = s.away.score;
    m.goals = s.events.filter(e => e.kind === 'goal').map(e => ({ clock: e.clock, who: e.who, teamId: e.teamId, own: e.own, pen: e.pen }));
    if (m.status.state === 'post') {
      const h = +m.home.score, a = +m.away.score;
      m.home.winner = h > a; m.away.winner = a > h;
    }
    return s;
  }
  let liveBusy = false;
  async function liveTick(force) {
    if (liveBusy) return; liveBusy = true;
    try {
      const now = Date.now();
      const due = S.matches.filter(m => m.status.state === 'in' || (m.status.state === 'pre' && new Date(m.date) - now < 5 * 60000 && now - new Date(m.date) < 3 * 3600000));
      if (!due.length && !force) return;
      const before = due.map(m => m.status.state);
      await pool(due, 3, fetchSummary);
      const ended = due.filter((m, k) => m.status.state === 'post' && before[k] !== 'post');
      if (ended.length) { await clearReminders(ended); addResults(ended); S.matches = S.matches.filter(m => !ended.includes(m)); }
      save(); renderHome();
      const open = $('#sheet').dataset.match; if (open && due.some(m => m.id === open)) showMatch(open, true);
    } catch (e) { } finally { liveBusy = false; }
  }

  // ------------------------------------------------------------------ match details sheet
  function openSheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').classList.remove('hidden'); $('#sheetBg').classList.remove('hidden'); delete $('#sheet').dataset.match; }
  function closeSheet() { $('#sheet').classList.add('hidden'); $('#sheetBg').classList.add('hidden'); delete $('#sheet').dataset.match; }
  function detailHtml(m) {
    const c = chan(m), tv = S.tv[m.id] || {};
    const ms = new Date(m.date).getTime() - Date.now();
    const plan = C.reminderPlan(m, S.settings).filter(r => r.kind !== 'repeat');
    const live = m.status.state === 'in', post = m.status.state === 'post';
    const item = (ic, label, val) => `<div class="d-item"><span class="ic">${ic}</span><div><small>${label}</small><b>${val}</b></div></div>`;
    return `<div class="d-head ${live ? 'is-live' : ''}">
        ${live || post ? `<div class="d-status ${live ? 'live' : ''}">${live ? '● ' : ''}${esc(liveLine(m))}</div>` : ''}
        <div class="d-teams">
          <div>${logoImg(m.home)}<b>${esc(teamAr(m.home))}</b></div>
          <div class="vs ${live || post ? 'score' : ''}">${m.status.state === 'pre' ? 'VS' : scoreTxt(m)}</div>
          <div>${logoImg(m.away)}<b>${esc(teamAr(m.away))}</b></div>
        </div>
      </div>
      <div id="d-live"></div>
      <div class="d-grid">
        ${item('🏆', 'البطولة', esc(leagueName(m)) + (m.stage ? ' — ' + esc(m.stage) : ''))}
        ${item('🗓️', 'اليوم والتاريخ', esc(fmtDate(m.date)))}
        ${item('🕒', 'الساعة (بتوقيت الأردن)', esc(fmtTime(m.date)) + (m.timeValid ? '' : ' (الموعد غير نهائي)'))}
        ${m.status.state === 'pre' ? item('⏳', 'المتبقي', esc(C.countdownAr(ms))) : item('📊', 'الحالة', esc(liveLine(m)))}
        ${item('📺', c.exact ? 'القناة الناقلة (عربية)' : 'القناة المعتادة لهذه البطولة (عربية)', c.ar ? esc(c.ar) : '<span class="hint">لم تُعلن بعد</span>')}
        ${item('🎙️', 'المعلق', c.comm ? esc(c.comm) : '<span class="hint">لم يُعلن بعد</span>')}
        ${item('🛰️', 'على قمر عاموس 4° غرب', c.amos ? esc(c.amos) : '<span class="hint">غير معروفة — أضفها من الإعدادات</span>')}
        ${m.broadcasts.length ? item('🌍', 'قنوات عالمية', esc(m.broadcasts.join('، '))) : ''}
        ${m.venue ? item('🏟️', 'الملعب', esc(m.venue)) : ''}
        ${post ? '' : (plan.length && !S.muted[m.id] ? item('🔔', 'التذكيرات', plan.map(r => r.off === 0 ? 'عند البداية' : 'قبل ' + esc(C.durationAr(r.off))).join('، ')) : item('🔕', 'التذكيرات', S.muted[m.id] ? 'متوقفة لهذه المباراة' : 'لا يوجد'))}
        ${tv.noNames ? `<p class="hint">لمعرفة القناة والمعلق تلقائياً اكتب الاسم العربي للفريق من صفحة «المفضلة» (زر ✏️).</p>` : ''}
        <p class="hint">${c.exact ? `القناة من ${esc(tv.src || 'المواقع الرياضية')}.` : 'القناة المعروضة هي الناقل المعتاد للبطولة، وتُستبدل بالقناة الدقيقة فور إعلانها.'} قنوات عاموس تقديرية ويمكن تعديلها من الإعدادات.</p>
      </div>
      <div id="d-extra"></div>
      <div class="d-actions">
        ${post ? '' : `<button class="btn" data-act="tv" data-id="${esc(m.id)}">🔄 تحديث القناة والمعلق</button>
        <button class="btn ghost" data-act="mute" data-id="${esc(m.id)}">${S.muted[m.id] ? '🔔 تشغيل التذكير' : '🔕 إيقاف التذكير'}</button>`}
        ${tv.url ? `<button class="btn ghost" data-act="open" data-url="${esc(tv.url)}">🔗 صفحة المباراة</button>` : ''}
        <button class="btn ghost" data-act="share" data-id="${esc(m.id)}">📤 مشاركة</button>
      </div>`;
  }
  function showMatch(id, keepScroll) {
    const m = S.matches.find(x => x.id === id) || S.results.find(x => x.id === id); if (!m) return;
    const top = $('#sheet').scrollTop;
    openSheet(detailHtml(m));
    $('#sheet').dataset.match = id;
    if (keepScroll) $('#sheet').scrollTop = top;
    renderExtra(m);
  }
  async function renderExtra(m) {
    try {
      const cached = summaryCache[m.id];
      const s = cached && Date.now() - cached.at < 45000 ? cached.s : await fetchSummary(m);
      if ($('#sheet').dataset.match !== m.id) return;
      const name = id => id === m.home.id ? teamAr(m.home) : id === m.away.id ? teamAr(m.away) : '';
      let live = '';
      if (s.events.length) {
        const ic = { goal: '⚽', yellow: '🟨', red: '🟥', sub: '🔄' };
        live += `<h4 class="sec">⏱️ أحداث المباراة</h4><div class="timeline">` + s.events.map(e =>
          `<div class="ev ${e.teamId === m.home.id ? 'home' : 'away'} ${e.kind}"><span class="ev-clock">${esc(e.clock)}</span><span class="ev-ic">${ic[e.kind]}</span><span class="ev-who">${esc(e.who)}${e.pen ? ' (ركلة جزاء)' : ''}${e.own ? ' (عكسي)' : ''}${e.kind === 'sub' && e.extra ? ' ⇄ ' + esc(e.extra) : ''}<small>${esc(name(e.teamId))}</small></span></div>`).join('') + `</div>`;
      }
      if (s.stats.length) {
        live += `<h4 class="sec">📊 إحصائيات المباراة</h4>` + s.stats.map(st => {
          const a = parseFloat(st.byTeam[m.home.id]) || 0, b = parseFloat(st.byTeam[m.away.id]) || 0, t = a + b || 1;
          return `<div class="stat-row"><div class="stat-nums"><b>${esc(st.byTeam[m.home.id])}</b><span>${esc(st.label)}</span><b>${esc(st.byTeam[m.away.id])}</b></div>
            <div class="stat-bar"><i class="h" style="width:${a / t * 100}%"></i><i class="a" style="width:${b / t * 100}%"></i></div></div>`;
        }).join('');
      }
      if (s.lineups.length) {
        live += `<h4 class="sec">👕 التشكيلة الأساسية</h4><div class="lineups">` + [m.home, m.away].map(t => {
          const l = s.lineups.find(x => x.teamId === t.id); if (!l) return '';
          return `<div class="lu"><b>${esc(teamAr(t))}${l.formation ? ' <small>(' + esc(l.formation) + ')</small>' : ''}</b>${l.starters.map(p => `<div><i>${esc(p.n)}</i>${esc(p.name)}</div>`).join('')}</div>`;
        }).join('') + `</div>`;
      }
      if ($('#d-live')) $('#d-live').innerHTML = live ? `<div class="extra">${live}</div>` : '';
      let extra = '';
      const badge = r => r ? `<i class="fm ${r}">${r === 'W' ? 'ف' : r === 'L' ? 'خ' : 'ت'}</i>` : '';
      const forms = [m.home, m.away].map(t => { const f = s.form.find(x => x.id === t.id); return f && f.res.length ? `<div class="form-row"><span>${esc(teamAr(t))}</span><span>${f.res.map(badge).join('')}</span></div>` : ''; }).join('');
      if (forms) extra += `<h4 class="sec">📈 آخر 5 مباريات</h4>` + forms;
      if (s.h2h.length) extra += `<h4 class="sec">⚔️ آخر المواجهات بينهما</h4>` + s.h2h.map(e => {
        const home = e.homeId === m.home.id ? m.home : m.away, away = home === m.home ? m.away : m.home;
        const dt = e.date ? new Date(e.date).toLocaleDateString(LOCALE, { year: 'numeric', month: 'short', day: 'numeric', timeZone: TZ }) : '';
        return `<div class="h2h"><small>${esc(dt)}${e.league ? ' • ' + esc(e.league) : ''}</small><b>${esc(teamAr(home))} ${esc(e.hs)} - ${esc(e.as)} ${esc(teamAr(away))}</b></div>`;
      }).join('');
      if ($('#d-extra')) $('#d-extra').innerHTML = extra ? `<div class="extra">${extra}</div>` : '';
    } catch (e) { }
  }

  async function sheetAction(btn) {
    const act = btn.dataset.act;
    if (act === 'tv') {
      const m = S.matches.find(x => x.id === btn.dataset.id); if (!m) return;
      btn.innerHTML = '<span class="loading-dots">جاري البحث</span>';
      await tvFor(m, true); save(); render(); showMatch(m.id); scheduleAll();
      const tv = S.tv[m.id];
      toast(tv.channel || tv.commentator ? 'تم ✅' : 'لم تُعلن القناة بعد — جرّب قبل المباراة بيوم');
    } else if (act === 'mute') {
      toggleMute(btn.dataset.id); showMatch(btn.dataset.id);
    } else if (act === 'open') {
      openUrl(btn.dataset.url);
    } else if (act === 'lstv') {
      openUrl('https://www.livesoccertv.com/search/?q=' + encodeURIComponent(btn.dataset.q));
    } else if (act === 'share') {
      const m = S.matches.find(x => x.id === btn.dataset.id); if (!m) return;
      const tv = S.tv[m.id] || {};
      const text = `⚽ ${teamAr(m.home)} × ${teamAr(m.away)}\n🏆 ${leagueName(m)}\n🗓️ ${fmtDate(m.date)}\n🕒 ${fmtTime(m.date)}` +
        (tv.channel ? `\n📺 ${tv.channel}` : '') + (tv.commentator ? `\n🎙️ ${tv.commentator}` : '') + `\n\n— MHM Match`;
      try { if (Share) await Share.share({ title: 'موعد مباراة', text }); else await navigator.clipboard.writeText(text); } catch (e) { }
    }
  }
  async function openUrl(url) { try { if (Browser) await Browser.open({ url }); else window.open(url, '_blank'); } catch (e) { window.open(url, '_blank'); } }
  function toggleMute(id) {
    if (S.muted[id]) delete S.muted[id]; else S.muted[id] = true;
    save(); renderHome(); scheduleAll();
    toast(S.muted[id] ? '🔕 تم إيقاف التذكير لهذه المباراة' : '🔔 تم تشغيل التذكير');
  }

  // ------------------------------------------------------------------ favourites
  function isNat(t) { return /countries/.test(t.logo || '') || L.LEAGUES.some(l => l.type === 'nat' && l.slug === t.league); }
  function addFav(t, btn) {
    if (favById(t.id)) return removeFav(t.id, btn);
    S.favs.push({ id: t.id, name: t.name, ar: N.arabicName(t.name), logo: t.logo, kind: isNat(t) ? 'nat' : 'club', leagues: t.league ? [t.league] : [] });
    save(); celebrate(btn); haptic();
    toast(`⭐ أضيف ${N.arabicName(t.name) || t.name}`);
    renderFavs(); scheduleRefreshSoon();
  }
  function removeFav(id, btn) {
    S.favs = S.favs.filter(f => f.id !== id); save();
    if (btn) { btn.classList.remove('on'); btn.textContent = '☆'; }
    renderFavs(); scheduleRefreshSoon();
  }
  let refreshSoonT = null;
  function scheduleRefreshSoon() { clearTimeout(refreshSoonT); refreshSoonT = setTimeout(() => refresh(), 1500); }
  function renderFavs() {
    const list = S.favs.filter(f => f.kind === S.favSeg);
    document.querySelectorAll('#favSeg button').forEach(b => b.classList.toggle('on', b.dataset.k === S.favSeg));
    if (!list.length) {
      $('#favList').innerHTML = `<div class="empty"><img src="img/ball.svg" alt=""><h3>لا يوجد ${S.favSeg === 'club' ? 'أندية' : 'منتخبات'} في المفضلة</h3><button class="btn" data-go="add">➕ إضافة</button></div>`;
      return;
    }
    $('#favList').innerHTML = list.map((f, i) => `<div class="team-row" data-fid="${esc(f.id)}" style="animation-delay:${i * 40}ms">
      <span class="handle" title="اسحب للترتيب">⠿</span>
      ${logoImg(f)}
      <div class="tn"><b>${esc(f.ar || f.name)}</b><small>${esc(f.name)}${f.leagues && f.leagues[0] ? ' • ' + esc(L.leagueAr(f.leagues[0])) : ''}</small></div>
      <button class="small" data-edit="${esc(f.id)}" title="الاسم العربي">✏️</button>
      <button class="small" data-fix="${esc(f.id)}" title="مباريات الفريق">📅</button>
      <button class="star on" data-unfav="${esc(f.id)}">★</button></div>`).join('');
  }
  async function teamFixtures(id) {
    const f = favById(id); if (!f) return;
    openSheet(`<h3>📅 مباريات ${esc(f.ar || f.name)} القادمة</h3><p class="loading-dots hint">جاري التحميل</p>`);
    try {
      const ms = C.mergeMatches([await teamSchedule(f)]).filter(m => new Date(m.date).getTime() > Date.now() - 3 * 3600000).slice(0, 20);
      const ids = favIds();
      $('#sheetBody').innerHTML = `<h3>📅 مباريات ${esc(f.ar || f.name)} القادمة</h3>` + (ms.length ? ms.map(m => {
        const other = m.home.id === id ? m.away : m.home; const both = ids.has(other.id);
        return `<div class="team-row">${logoImg(other)}<div class="tn"><b>${both ? '⭐ ' : ''}ضد ${esc(teamAr(other))}</b>
          <small>${esc(fmtDay(m.date))} — ${esc(fmtTime(m.date))} • ${esc(leagueName(m))}</small></div><span class="tag days">${esc(daysTag(m.date))}</span></div>`;
      }).join('') + '<p class="hint">⭐ = الخصم من مفضلتك (سيصلك تذكير لها).</p>' : '<p class="hint">لا توجد مباريات معلنة حالياً.</p>');
    } catch (e) { $('#sheetBody').innerHTML = '<p class="hint">تعذر التحميل — تحقق من الإنترنت.</p>'; }
  }
  function editArabic(id) {
    const f = favById(id); if (!f) return;
    openSheet(`<h3>✏️ الاسم العربي لـ ${esc(f.name)}</h3>
      <p class="hint">يُستخدم لعرض الاسم ولمطابقة المباراة في مواقع «في الجول» و«يلاكورة» لمعرفة القناة والمعلق. اكتبه كما يُكتب في هذه المواقع.</p>
      <div class="search"><input id="arName" value="${esc(f.ar || '')}" placeholder="مثلاً: الفيصلي"><button id="arSave">حفظ</button></div>`);
    $('#arSave').onclick = () => {
      f.ar = $('#arName').value.trim(); save(); closeSheet(); render();
      for (const m of S.matches) if (m.home.id === id || m.away.id === id) delete S.tv[m.id];
      enrichTv(S.matches).then(() => { render(); scheduleAll(); });
    };
  }

  // ------------------------------------------------------------------ add / search view
  function teamRowHtml(t, i) {
    const on = !!favById(t.id);
    return `<div class="team-row" style="animation-delay:${Math.min(i, 15) * 30}ms">${logoImg(t)}
      <div class="tn"><b>${esc(N.arabicName(t.name) || t.name)}</b><small>${esc(t.name)}${t.sub ? ' • ' + esc(t.sub) : ''}</small></div>
      <button class="star ${on ? 'on' : ''}" data-fav='${esc(JSON.stringify({ id: t.id, name: t.name, logo: t.logo, league: t.league }))}'>${on ? '★' : '☆'}</button></div>`;
  }
  async function doSearch() {
    const q = $('#q').value;
    if (!q.trim()) { $('#searchResults').innerHTML = ''; return; }
    $('#searchResults').innerHTML = skeletonRows();
    try {
      const r = await searchTeams(q);
      $('#searchResults').innerHTML = r.length ? r.map(teamRowHtml).join('') : `<p class="hint">لا نتائج. جرّب الاسم بالإنجليزية (مثلاً: Al Faisaly) أو تصفّح الدوري بالأسفل.</p>`;
    } catch (e) { $('#searchResults').innerHTML = '<p class="hint">تعذر البحث — تحقق من الإنترنت.</p>'; }
  }
  function renderLeagueGrid() {
    document.querySelectorAll('#addSeg button').forEach(b => b.classList.toggle('on', b.dataset.k === S.addSeg));
    $('#leagueGrid').innerHTML = L.LEAGUES.filter(l => l.type === S.addSeg).map((l, i) =>
      `<button class="league-tile" data-league="${esc(l.slug)}" style="animation-delay:${i * 25}ms"><span>${l.type === 'nat' ? '🌍' : '🏆'}</span>${esc(l.ar)}</button>`).join('');
  }
  async function openLeague(slug) {
    const ar = L.leagueAr(slug);
    openSheet(`<h3>🏆 ${esc(ar)}</h3><p class="hint loading-dots">جاري تحميل الفرق</p>`);
    try {
      const teams = await leagueTeams(slug);
      $('#sheetBody').innerHTML = `<h3>🏆 ${esc(ar)}</h3><p class="hint">اضغط ☆ لإضافة الفريق للمفضلة.</p>` +
        (teams.length ? teams.map(teamRowHtml).join('') : '<p class="hint">لا توجد قائمة فرق لهذه البطولة حالياً — استخدم البحث بالأعلى.</p>');
    } catch (e) { $('#sheetBody').innerHTML = `<h3>🏆 ${esc(ar)}</h3><p class="hint">هذه البطولة غير متاحة حالياً — استخدم البحث بالأعلى.</p>`; }
  }

  // ------------------------------------------------------------------ settings view
  const OFFSETS = [[10080, 'قبل أسبوع'], [2880, 'قبل يومين'], [1440, 'قبل يوم'], [720, 'قبل 12 ساعة'], [180, 'قبل 3 ساعات'], [120, 'قبل ساعتين'], [60, 'قبل ساعة'], [30, 'قبل 30 دقيقة'], [15, 'قبل 15 دقيقة'], [0, 'عند بدء المباراة']];
  function renderSettings() {
    const st = S.settings;
    const known = OFFSETS.map(o => o[0]);
    const extra = st.offsets.filter(o => !known.includes(o)).map(o => [o, 'قبل ' + C.durationAr(o)]);
    $('#offsetChips').innerHTML = OFFSETS.concat(extra).map(([v, t]) => `<button class="chip ${st.offsets.includes(v) ? 'on' : ''}" data-off="${v}">${t}</button>`).join('');
    $('#repeatCount').value = String(st.repeatCount);
    $('#repeatEvery').value = String(st.repeatEvery);
    $('#horizon').value = String(st.horizon);
    $('#resultDays').value = String(st.resultDays || 3);
    $('#quietOn').checked = !!st.quiet.on; $('#quietFrom').value = st.quiet.from; $('#quietTo').value = st.quiet.to;
    document.querySelectorAll('input[name=mode]').forEach(r => { r.checked = r.value === st.mode; });
    document.querySelectorAll('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.k === st.theme));
    $('#lcLeague').innerHTML = L.LEAGUES.map(l => `<option value="${esc(l.slug)}">${esc(l.ar)}</option>`).join('');
    const lc = Object.entries(st.leagueChannels);
    $('#leagueChannels').innerHTML = lc.length ? '<p class="hint">قنواتك المخصصة:</p>' + lc.map(([k, v]) => `<div class="lc"><span>🏆 ${esc(L.leagueAr(k))}: <b>${esc(v)}</b></span><button class="small" data-dellc="${esc(k)}">✕</button></div>`).join('') : '';
    $('#defaultChannels').innerHTML = `<details><summary>عرض القنوات الافتراضية لكل بطولة</summary>` + L.LEAGUES.filter(l => CH.DEFAULT_CHANNELS[l.slug]).map(l => {
      const d = CH.DEFAULT_CHANNELS[l.slug];
      return `<div class="lc col"><b>🏆 ${esc(l.ar)}</b>${d.ar ? `<span>📺 ${esc(d.ar)}</span>` : ''}${d.il ? `<span>🛰️ عاموس: ${esc(st.leagueChannels[l.slug] || d.il)}</span>` : ''}</div>`;
    }).join('') + `</details>`;
  }
  function settingsChanged(resched) { save(); renderSettings(); if (resched) scheduleAll(); }
  function applyTheme() {
    const t = S.settings.theme;
    const light = t === 'light' || (t === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
    document.body.classList.toggle('light', light);
  }

  // ------------------------------------------------------------------ misc ui
  let toastT = null;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), 2600); }
  function haptic() { try { Haptics && Haptics.impact({ style: 'MEDIUM' }); } catch (e) { } }
  function celebrate(btn) {
    if (btn) { btn.classList.add('on', 'pop'); btn.textContent = '★'; setTimeout(() => btn.classList.remove('pop'), 500); }
    const colors = ['#22c55e', '#facc15', '#ffffff', '#3b82f6', '#ef4444'];
    for (let i = 0; i < 24; i++) {
      const c = document.createElement('div'); c.className = 'confetti';
      c.style.background = colors[i % colors.length];
      c.style.setProperty('--x', (Math.random() * 300 - 150) + 'px'); c.style.setProperty('--y', (Math.random() * -260 - 40) + 'px');
      document.body.appendChild(c); setTimeout(() => c.remove(), 1100);
    }
  }
  function go(v) {
    document.querySelectorAll('.view').forEach(x => x.classList.toggle('active', x.id === 'view-' + v));
    document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    if (v === 'settings') { renderSettings(); renderSizeBar(); checkPerms(); }
    if (v === 'add') renderLeagueGrid();
    if (v === 'favs') renderFavs();
    if (v === 'results') { renderResults(); loadGoals(); }
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ events
  document.addEventListener('click', async e => {
    const el = e.target.closest('button, .mcard, .hero, [data-go]');
    if (!el) return;
    const d = el.dataset;
    if (d.v) return go(d.v);
    if (d.go) { closeSheet(); return go(d.go); }
    if (d.bell) { e.stopPropagation(); return toggleMute(d.bell); }
    if (d.l) { S.leagueFilter = d.l; return renderHome(); }
    if (d.hide) {
      const h = S.settings.hiddenBlocks = S.settings.hiddenBlocks || [];
      const i = h.indexOf(d.hide); if (i >= 0) h.splice(i, 1); else h.push(d.hide);
      save(); return applyLayout();
    }
    if (document.body.classList.contains('editing') && el.closest('#homeBlocks')) return;
    if (d.size) { S.settings.cardSize = d.size; save(); haptic(); return renderHome(); }
    if (d.hsize) { S.settings.heroSize = d.hsize; save(); haptic(); return renderHome(); }
    if (d.sizetoggle) { S.sizeOpen = !S.sizeOpen; return renderSizeBar(); }
    if (d.quick) { closeSheet(); return openQuickSearch(); }
    if (d.pop) { $('#q').value = d.pop; return doSearch(); }
    if (d.fav) { const t = JSON.parse(d.fav); return addFav(t, el); }
    if (d.unfav) return removeFav(d.unfav);
    if (d.edit) return editArabic(d.edit);
    if (d.fix) return teamFixtures(d.fix);
    if (d.league) return openLeague(d.league);
    if (d.act) return sheetAction(el);
    if (d.off != null && el.classList.contains('chip')) {
      const v = +d.off, o = S.settings.offsets;
      S.settings.offsets = o.includes(v) ? o.filter(x => x !== v) : o.concat(v);
      return settingsChanged(true);
    }
    if (d.dellc) { delete S.settings.leagueChannels[d.dellc]; return settingsChanged(true); }
    if (el.closest('#favSeg') && d.k) { S.favSeg = d.k; return renderFavs(); }
    if (el.closest('#addSeg') && d.k) { S.addSeg = d.k; return renderLeagueGrid(); }
    if (el.closest('#themeSeg') && d.k) { S.settings.theme = d.k; applyTheme(); return settingsChanged(false); }
    if (d.m) return showMatch(d.m);
  });
  $('#sheetBg').onclick = closeSheet;
  $('#btnRefresh').onclick = () => refresh(true);
  $('#btnSearch').onclick = doSearch;
  $('#q').addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });
  let qT = null; $('#q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(doSearch, 600); });
  $('#resultDays').onchange = e => { S.settings.resultDays = +e.target.value; settingsChanged(false); pruneResults(); save(); renderHome(); refresh(); };
  $('#repeatCount').onchange = e => { S.settings.repeatCount = +e.target.value; settingsChanged(true); };
  $('#repeatEvery').onchange = e => { S.settings.repeatEvery = +e.target.value; settingsChanged(true); };
  $('#horizon').onchange = e => { S.settings.horizon = +e.target.value; settingsChanged(false); refresh(); };
  document.querySelectorAll('input[name=mode]').forEach(r => r.onchange = () => { S.settings.mode = r.value; settingsChanged(false); refresh(); });
  $('#btnAddOffset').onclick = () => {
    const v = parseInt($('#customOffset').value, 10);
    if (v > 0 && !S.settings.offsets.includes(v)) { S.settings.offsets.push(v); $('#customOffset').value = ''; settingsChanged(true); }
  };
  $('#btnAddLC').onclick = () => {
    const t = $('#lcText').value.trim(); if (!t) return;
    S.settings.leagueChannels[$('#lcLeague').value] = t; $('#lcText').value = ''; settingsChanged(true); render();
  };
  $('#btnExact').onclick = openExact;
  $('#quietOn').onchange = e => { S.settings.quiet.on = e.target.checked; settingsChanged(true); };
  $('#quietFrom').onchange = e => { S.settings.quiet.from = e.target.value || '01:00'; settingsChanged(true); };
  $('#quietTo').onchange = e => { S.settings.quiet.to = e.target.value || '07:00'; settingsChanged(true); };

  // popular quick picks
  const POPULAR = ['الأردن', 'السعودية', 'مصر', 'المغرب', 'قطر', 'العراق', 'ريال مدريد', 'برشلونة', 'ليفربول', 'مانشستر سيتي', 'أرسنال', 'بايرن ميونخ', 'الهلال', 'النصر', 'الأهلي', 'الفيصلي', 'الوحدات'];
  $('#popular').innerHTML = '<span class="hint" style="width:100%">اختيارات سريعة:</span>' + POPULAR.map(p => `<button class="chip" data-pop="${esc(p)}">${esc(p)}</button>`).join('');

  // pull-to-refresh on the home screen
  (() => {
    let y0 = null, dy = 0; const ptr = $('#ptr');
    window.addEventListener('touchstart', e => { y0 = (window.scrollY === 0 && $('#view-home').classList.contains('active') && $('#sheet').classList.contains('hidden')) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
    window.addEventListener('touchmove', e => {
      if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0);
      ptr.style.height = Math.min(70, dy / 2) + 'px'; ptr.style.opacity = Math.min(1, dy / 120);
      ptr.firstElementChild.style.transform = `rotate(${dy * 2}deg)`;
    }, { passive: true });
    window.addEventListener('touchend', () => {
      if (y0 != null && dy > 130) { liveTick(true); refresh(true); }
      y0 = null; ptr.style.height = '0'; ptr.style.opacity = 0;
    });
  })();

  // quick team search (from the top bar / favourites) — no need to open a league
  function openQuickSearch() {
    openSheet(`<h3>🔍 ابحث عن نادٍ أو منتخب</h3><div class="search"><input id="qq" type="search" placeholder="اكتب اسم الفريق بالعربي أو الإنجليزي" autocomplete="off"></div><div id="qqRes"><p class="hint">مثال: الفيصلي، الأهلي، Liverpool، المغرب…</p></div>`);
    const inp = $('#qq'); setTimeout(() => inp.focus(), 250);
    let t = null;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => runSearch(inp.value, '#qqRes'), 450); });
  }
  async function runSearch(q, target) {
    const box = $(target); if (!box) return;
    if (!q.trim()) { box.innerHTML = ''; return; }
    box.innerHTML = skeletonRows();
    try {
      const r = await searchTeams(q);
      if ($(target)) $(target).innerHTML = r.length ? r.map(teamRowHtml).join('') : '<p class="hint">لا نتائج — جرّب الاسم بالإنجليزية.</p>';
    } catch (e) { if ($(target)) $(target).innerHTML = '<p class="hint">تعذر البحث — تحقق من الإنترنت.</p>'; }
  }
  function skeletonRows() { return Array.from({ length: 3 }, () => '<div class="team-row"><div class="sk sk-circle" style="width:38px;height:38px;margin:0"></div><div class="tn"><div class="sk sk-line" style="width:60%;margin:0"></div></div></div>').join(''); }
  $('#btnSearchTop').onclick = openQuickSearch;
  let fqT = null;
  $('#favQ').addEventListener('input', e => { clearTimeout(fqT); fqT = setTimeout(() => runSearch(e.target.value, '#favQRes'), 450); });

  // ------------------------------------------------------------------ drag & drop ordering
  // generic touch/mouse sorter: drag an item by its .handle; onDone(newOrderOfKeys)
  function makeSortable(container, itemSel, keyAttr, onDone) {
    let drag = null;
    container.addEventListener('pointerdown', e => {
      const h = e.target.closest('.handle'); if (!h || !container.contains(h)) return;
      const item = h.closest(itemSel); if (!item) return;
      e.preventDefault();
      const r = item.getBoundingClientRect();
      const ph = document.createElement('div'); ph.className = 'drag-ph'; ph.style.height = r.height + 'px';
      item.after(ph);
      item.classList.add('dragging');
      Object.assign(item.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', zIndex: 80 });
      drag = { item, ph, dy: e.clientY - r.top, id: e.pointerId };
      try { h.setPointerCapture(e.pointerId); } catch (er) { }
      haptic();
    });
    container.addEventListener('pointermove', e => {
      if (!drag) return;
      e.preventDefault();
      drag.item.style.top = (e.clientY - drag.dy) + 'px';
      const others = Array.from(container.querySelectorAll(itemSel)).filter(x => x !== drag.item && x.offsetParent !== null);
      let placed = false;
      for (const o of others) {
        const r = o.getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) { o.before(drag.ph); placed = true; break; }
      }
      if (!placed && others.length) others[others.length - 1].after(drag.ph);
      if (e.clientY < 70) window.scrollBy(0, -12); else if (e.clientY > innerHeight - 120) window.scrollBy(0, 12);
    });
    const end = () => {
      if (!drag) return;
      const { item, ph } = drag; drag = null;
      ph.replaceWith(item);
      item.classList.remove('dragging'); item.removeAttribute('style');
      item.classList.add('dropped'); setTimeout(() => item.classList.remove('dropped'), 400);
      onDone(Array.from(container.querySelectorAll(itemSel)).map(x => x.getAttribute(keyAttr)));
    };
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);
  }

  // home sections: order + visibility
  const BLOCK_NAMES = { stats: '👋 الترحيب والإحصائيات', hero: '⭐ المباراة القادمة', chips: '🏷️ فلتر البطولات', list: '📋 قائمة المباريات', favs: '🛡️ فرقي المفضلة ومبارياتها' };
  const DEFAULT_LAYOUT = ['stats', 'hero', 'chips', 'list', 'favs'];
  function applyLayout() {
    const order = (S.settings.layout || DEFAULT_LAYOUT).filter(k => BLOCK_NAMES[k]);
    for (const k of DEFAULT_LAYOUT) if (!order.includes(k)) order.push(k);
    const box = $('#homeBlocks'), hidden = S.settings.hiddenBlocks || [];
    for (const k of order) {
      const b = box.querySelector(`[data-block="${k}"]`); if (!b) continue;
      box.appendChild(b);
      b.classList.toggle('is-hidden', hidden.includes(k));
      if (!b.querySelector('.block-tools')) b.insertAdjacentHTML('afterbegin', `<div class="block-tools"><span class="handle">⠿</span><b>${BLOCK_NAMES[k]}</b><button class="small" data-hide="${k}">👁️</button></div>`);
      b.querySelector('[data-hide]').textContent = hidden.includes(k) ? '🙈' : '👁️';
    }
  }
  function setEditMode(on) {
    if (on) go('home');
    document.body.classList.toggle('editing', on);
    $('#editBar').classList.toggle('hidden', !on);
    if (on) { window.scrollTo(0, 0); haptic(); toast('✋ اسحب الأقسام لترتيبها'); }
  }
  applyLayout();
  makeSortable($('#homeBlocks'), '.hblock', 'data-block', order => { S.settings.layout = order; save(); });
  makeSortable($('#favList'), '.team-row', 'data-fid', ids => {
    const pos = new Map(ids.map((id, i) => [id, i]));
    const seg = S.favs.filter(f => pos.has(f.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id));
    let k = 0; S.favs = S.favs.map(f => pos.has(f.id) ? seg[k++] : f);
    save(); renderFavStrip();
  });
  $('#editDone').onclick = () => setEditMode(false);
  $('#btnArrange').onclick = () => setEditMode(true);
  $('#btnResetLayout').onclick = () => { S.settings.layout = DEFAULT_LAYOUT.slice(); S.settings.hiddenBlocks = []; save(); applyLayout(); toast('↺ تمت إعادة الترتيب الافتراضي'); };
  // long-press on a home section enters arrange mode
  (() => {
    let t = null, sx = 0, sy = 0;
    $('#homeBlocks').addEventListener('pointerdown', e => {
      if (document.body.classList.contains('editing') || e.target.closest('button, .handle')) return;
      sx = e.clientX; sy = e.clientY;
      t = setTimeout(() => { t = null; setEditMode(true); }, 650);
    });
    const cancel = e => { if (t && (!e || e.type !== 'pointermove' || Math.hypot(e.clientX - sx, e.clientY - sy) > 10)) { clearTimeout(t); t = null; } };
    ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(ev => $('#homeBlocks').addEventListener(ev, cancel));
  })();

  // onboarding (first launch only)
  function onboarding() {
    if (store.get('onboarded', false)) return;
    const ob = $('#onboard'); ob.classList.remove('hidden');
    let i = 0; const slides = $('#obSlides');
    $('#obNext').onclick = () => {
      i++;
      if (i >= 3) { ob.classList.add('hidden'); store.set('onboarded', true); go(S.favs.length ? 'home' : 'add'); return; }
      slides.querySelectorAll('.ob-slide').forEach((x, k) => x.classList.toggle('on', k === i));
      document.querySelectorAll('#obDots i').forEach((d, k) => d.classList.toggle('on', k === i));
      if (i === 2) $('#obNext').textContent = 'ابدأ الآن ⚽';
    };
  }
  $('#btnTestNotif').onclick = async () => {
    if (!isNative || !LN) return toast('التجربة تعمل على الهاتف فقط');
    await ensureChannel();
    await LN.schedule({ notifications: [{ id: 999001, channelId: 'matches', smallIcon: 'ic_stat_notify', title: '⏰ تجربة تذكير — MHM Match', body: 'هكذا سيصلك تنبيه المباراة ⚽\n📺 القناة  •  🎙️ المعلق', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true } }] });
    toast('سيصلك تنبيه تجريبي بعد 5 ثوانٍ');
  };
  // ---- backup: favourites (+ settings) as a .json file — save to phone, or share to Google Drive / WhatsApp…
  const FS = plugin('Filesystem');
  function backupData() { return JSON.stringify({ app: 'mhm-match', v: 2, date: new Date().toISOString(), favs: S.favs, settings: S.settings }, null, 1); }
  const backupName = () => `MHM-Match-backup-${new Date().toISOString().slice(0, 10)}.json`;
  async function saveBackupToPhone() {
    if (!S.favs.length) return toast('لا توجد فرق مفضلة لحفظها');
    if (!isNative || !FS) { downloadBackup(); return; }
    try {
      try { await FS.requestPermissions(); } catch (e) { }
      await FS.writeFile({ path: 'MHM-Match/' + backupName(), data: backupData(), directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
      toast('✅ تم الحفظ في: Documents/MHM-Match');
    } catch (e) { console.warn(e); toast('تعذر الحفظ المباشر — اختر مكان الحفظ من المشاركة'); shareBackup(); }
  }
  async function shareBackup() {
    if (!S.favs.length) return toast('لا توجد فرق مفضلة لحفظها');
    if (!isNative || !FS || !Share) { downloadBackup(); return; }
    try {
      const r = await FS.writeFile({ path: backupName(), data: backupData(), directory: 'CACHE', encoding: 'utf8' });
      await Share.share({ title: 'نسخة احتياطية — MHM Match', text: `فرقي المفضلة (${S.favs.length})`, files: [r.uri], dialogTitle: 'احفظ النسخة في Google Drive أو أي مكان' });
    } catch (e) { if (!/cancel/i.test(String(e && e.message))) toast('تعذرت المشاركة'); }
  }
  function downloadBackup() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([backupData()], { type: 'application/json' })); a.download = backupName(); a.click();
  }
  function applyBackup(text) {
    const d = JSON.parse(text);
    if (!d || !Array.isArray(d.favs)) throw new Error('bad');
    const before = S.favs.length;
    for (const f of d.favs) if (f && f.id && !favById(String(f.id))) S.favs.push(f);
    if (d.settings) S.settings = Object.assign({}, DEFAULTS, d.settings, { quiet: Object.assign({}, DEFAULTS.quiet, d.settings.quiet || {}) });
    save(); closeSheet(); applyTheme(); renderSettings(); render(); refresh(true);
    toast(`✅ تمت الاستعادة — أضيف ${S.favs.length - before} فريق`);
  }
  $('#btnSavePhone').onclick = saveBackupToPhone;
  $('#btnExport').onclick = shareBackup;
  $('#btnImport').onclick = () => {
    openSheet(`<h3>📥 استعادة نسخة احتياطية</h3>
      <p class="hint">اختر ملف النسخة (.json) من الهاتف أو من Google Drive. الفرق الموجودة لن تُحذف، فقط تُضاف الناقصة.</p>
      <label class="btn file-btn">📂 اختيار ملف النسخة<input type="file" id="impFile" accept=".json,application/json,text/plain" hidden></label>
      <p class="hint">أو الصق نص النسخة هنا:</p>
      <textarea id="impTxt" style="width:100%;height:110px;border-radius:12px;background:var(--card);color:var(--txt);border:1px solid var(--line)"></textarea>
      <button class="btn ghost" id="impGo">استعادة من النص</button>`);
    $('#impFile').onchange = e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { try { applyBackup(rd.result); } catch (er) { toast('الملف غير صالح'); } };
      rd.readAsText(f);
    };
    $('#impGo').onclick = () => { try { applyBackup($('#impTxt').value); } catch (e) { toast('النص غير صالح'); } };
  };

  // ------------------------------------------------------------------ boot
  async function boot() {
    applyTheme(); setUpdateText(); await purgeFinished(); render(); renderLeagueGrid();
    setTimeout(onboarding, 3700);
    setTimeout(() => $("#splash").classList.add("gone"), 3600);
    if (isNative && LN) {
      await ensureChannel();
      LN.addListener('localNotificationActionPerformed', a => {
        const id = a && a.notification && a.notification.extra && a.notification.extra.matchId;
        if (id) { go('home'); setTimeout(() => showMatch(id), 300); }
      });
      checkPerms();
    }
    if (AppP) {
      AppP.addListener('appStateChange', s => { if (s.isActive) { purgeFinished(); liveTick(); loadGoals(); } if (s.isActive && Date.now() - S.lastRefresh > 30 * 60000) refresh(); });
      AppP.addListener('backButton', () => {
        if (document.body.classList.contains('editing')) setEditMode(false);
        else if (!$('#sheet').classList.contains('hidden')) closeSheet();
        else if (!$('#view-home').classList.contains('active')) go('home');
        else AppP.exitApp();
      });
    }
    if (Date.now() - S.lastRefresh > 20 * 60000 || !S.matches.length) refresh(); else scheduleAll();
    setInterval(() => { purgeFinished(); renderStats(); }, 60000);
    liveTick();   // live scores are fetched when the app is opened / resumed (and by pull-to-refresh) — no background polling
    // keep live scores fresh while the app is open
  }
  if (window.matchMedia) window.matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);
  boot();
})();
