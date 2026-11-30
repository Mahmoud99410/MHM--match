// Pure logic (no DOM, no network) — shared by the app and the Node tests.
(function (root) {
  const N = (typeof module !== 'undefined' && module.exports) ? require('./names.js') : root.MHMNames;

  // ---------- ESPN event -> match
  function logoOf(team) {
    if (!team) return '';
    if (team.logo) return team.logo;
    if (Array.isArray(team.logos) && team.logos[0]) return team.logos[0].href;
    return '';
  }
  function parseEspnEvent(ev, leagueHint) {
    try {
      const comp = (ev.competitions && ev.competitions[0]) || {};
      const cs = comp.competitors || [];
      const home = cs.find(c => c.homeAway === 'home') || cs[0];
      const away = cs.find(c => c.homeAway === 'away') || cs[1];
      if (!home || !away) return null;
      const t = c => ({
        id: String(c.id || (c.team && c.team.id)),
        name: (c.team && (c.team.displayName || c.team.name)) || '',
        short: (c.team && (c.team.shortDisplayName || c.team.abbreviation)) || '',
        logo: logoOf(c.team),
        score: c.score && typeof c.score === 'object' ? (c.score.displayValue ?? c.score.value) : c.score,
        winner: !!c.winner,
      });
      const st = (comp.status || ev.status || {});
      const type = st.type || {};
      const league = ev.league || leagueHint || {};
      const bc = [];
      for (const b of (comp.broadcasts || [])) {
        const nm = (b.media && b.media.shortName) || (b.names && b.names.join(', '));
        if (nm && !bc.includes(nm)) bc.push(nm);
      }
      return {
        id: String(ev.id),
        date: ev.date || comp.date,
        timeValid: ev.timeValid !== false,
        league: { slug: league.slug || (leagueHint && leagueHint.slug) || '', name: league.name || league.abbreviation || (ev.season && ev.season.displayName) || '' },
        stage: (ev.seasonType && ev.seasonType.name) || '',
        home: t(home), away: t(away),
        venue: (comp.venue && comp.venue.fullName) ? comp.venue.fullName + (comp.venue.address && comp.venue.address.city ? ' — ' + comp.venue.address.city : '') : '',
        status: { state: type.state || 'pre', completed: !!type.completed, name: type.name || '', detail: type.shortDetail || type.detail || '', clock: st.displayClock || '', period: st.period || 0 },
        broadcasts: bc,
      };
    } catch (e) { return null; }
  }

  // ---------- live status in Arabic
  function statusAr(st) {
    const n = (st && st.name) || '', s = (st && st.state) || 'pre';
    if (/HALFTIME/.test(n)) return 'استراحة بين الشوطين';
    if (/FIRST_HALF/.test(n)) return 'الشوط الأول';
    if (/SECOND_HALF/.test(n)) return 'الشوط الثاني';
    if (/END_OF_REGULATION|END_OF_EXTRATIME/.test(n)) return 'انتظار الأشواط الإضافية';
    if (/OVERTIME|EXTRA_TIME/.test(n)) return 'الأشواط الإضافية';
    if (/SHOOTOUT|PENALT/.test(n)) return 'ركلات الترجيح';
    if (/POSTPONED/.test(n)) return 'مؤجلة';
    if (/CANCEL|ABANDON/.test(n)) return 'ملغاة';
    if (/DELAY/.test(n)) return 'متأخرة';
    if (/FULL_TIME|FINAL/.test(n) || s === 'post') return 'انتهت';
    if (s === 'in') return st.period === 2 ? 'الشوط الثاني' : 'مباشر';
    return 'لم تبدأ';
  }

  // ---------- ESPN match summary -> live details
  const STAT_AR = { possessionPct: 'الاستحواذ %', totalShots: 'التسديدات', shotsOnTarget: 'على المرمى', wonCorners: 'الركنيات', foulsCommitted: 'الأخطاء', offsides: 'التسلل', yellowCards: 'بطاقات صفراء', redCards: 'بطاقات حمراء', saves: 'تصديات' };
  function parseSummary(d) {
    const out = { status: null, home: null, away: null, events: [], stats: [], lineups: [], form: [], h2h: [] };
    if (!d) return out;
    try {
      const comp = ((d.header || {}).competitions || [])[0] || {};
      const cs = comp.competitors || [];
      const h = cs.find(c => c.homeAway === 'home'), a = cs.find(c => c.homeAway === 'away');
      if (h) out.home = { id: String(h.id || (h.team && h.team.id)), score: h.score };
      if (a) out.away = { id: String(a.id || (a.team && a.team.id)), score: a.score };
      const st = comp.status || {};
      if (st.type) out.status = { state: st.type.state, completed: !!st.type.completed, name: st.type.name || '', detail: st.type.shortDetail || '', clock: st.displayClock || '', period: st.period || 0 };
    } catch (e) { }
    for (const k of (d.keyEvents || [])) {
      const t = ((k.type && (k.type.type || k.type.text)) || '').toLowerCase();
      let kind = '';
      if (k.scoringPlay || /goal/.test(t)) kind = 'goal';
      else if (/red/.test(t)) kind = 'red';
      else if (/yellow/.test(t)) kind = 'yellow';
      else if (/substitution/.test(t)) kind = 'sub';
      else continue;
      const who = (k.participants || []).map(p => p.athlete && p.athlete.displayName).filter(Boolean);
      out.events.push({ kind, clock: (k.clock && k.clock.displayValue) || '', teamId: String((k.team && k.team.id) || ''), who: who[0] || k.shortText || '', extra: who[1] || '', own: /own/.test(t), pen: /penalty/.test(t) });
    }
    const bt = ((d.boxscore || {}).teams || []);
    if (bt.length === 2) {
      const val = (team, name) => { const x = (team.statistics || []).find(s => s.name === name); return x ? x.displayValue : null; };
      for (const name of Object.keys(STAT_AR)) {
        const a = val(bt[0], name), b = val(bt[1], name);
        if (a != null && b != null) out.stats.push({ label: STAT_AR[name], byTeam: { [String(bt[0].team.id)]: a, [String(bt[1].team.id)]: b } });
      }
    }
    for (const r of (d.rosters || [])) {
      const starters = (r.roster || []).filter(p => p.starter).map(p => ({ n: p.jersey || '', name: (p.athlete && p.athlete.displayName) || '', pos: (p.position && p.position.abbreviation) || '' }));
      if (starters.length) out.lineups.push({ teamId: String((r.team && r.team.id) || ''), formation: r.formation || '', starters });
    }
    out.form = ((d.boxscore && d.boxscore.form) || []).map(f => ({ id: String(f.team && f.team.id), res: (f.events || []).slice(0, 5).map(e => String(e.gameResult || '').toUpperCase()) }));
    out.h2h = (((d.headToHeadGames || [])[0] || {}).events || []).slice(0, 5).filter(e => e.homeTeamScore != null && e.awayTeamScore != null)
      .map(e => ({ date: e.gameDate, league: e.leagueName || '', homeId: String(e.homeTeamId), hs: e.homeTeamScore, as: e.awayTeamScore }));
    return out;
  }

  // ---------- which matches the user wants
  // mode 'both' = both teams are favourites (default) ; 'any' = at least one favourite
  function isWanted(m, favIds, mode) {
    const h = favIds.has(m.home.id), a = favIds.has(m.away.id);
    return mode === 'any' ? (h || a) : (h && a);
  }

  function mergeMatches(lists) {
    const map = new Map();
    for (const list of lists) for (const m of list) if (m && m.id) {
      const old = map.get(m.id);
      if (!old) map.set(m.id, m);
      else map.set(m.id, { ...old, ...m, broadcasts: Array.from(new Set([...(old.broadcasts || []), ...(m.broadcasts || [])])), league: (m.league && m.league.slug) ? m.league : old.league });
    }
    return Array.from(map.values()).sort((x, y) => new Date(x.date) - new Date(y.date));
  }

  // ---------- reminders
  // settings.offsets: minutes before kickoff, e.g. [2880, 1440, 180, 120, 60, 0]
  // settings.repeatCount / repeatEvery: extra alerts after kickoff alert (minutes)
  function reminderPlan(m, settings, now) {
    const t0 = new Date(m.date).getTime();
    const out = [];
    const offs = Array.from(new Set((settings.offsets || []).map(Number))).sort((a, b) => b - a);
    for (const off of offs) {
      out.push({ at: t0 - off * 60000, off, kind: off === 0 ? 'start' : 'before' });
    }
    if (offs.includes(0)) {
      const n = Math.max(0, Math.min(10, settings.repeatCount | 0));
      const every = Math.max(1, settings.repeatEvery | 0 || 5);
      for (let i = 1; i <= n; i++) out.push({ at: t0 + i * every * 60000, off: -i * every, kind: 'repeat' });
    }
    const nowMs = now == null ? Date.now() : now;
    return out.filter(r => r.at > nowMs + 5000).filter(r => r.kind !== 'before' || !inQuiet(r.at, settings.quiet));
  }

  // quiet hours: {on, from:'01:00', to:'07:00'} in device local time — "before" reminders inside are skipped
  function inQuiet(ms, q) {
    if (!q || !q.on) return false;
    const d = new Date(ms), cur = d.getHours() * 60 + d.getMinutes();
    const p = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
    const a = p(q.from), b = p(q.to);
    return a <= b ? (cur >= a && cur < b) : (cur >= a || cur < b);
  }

  // has the match ended? (by status, or — offline — 2.5 hours after kick-off)
  function isFinished(m, now) {
    const nowMs = now == null ? Date.now() : now;
    if (m.status && (m.status.completed || m.status.state === 'post')) return true;
    if (m.status && m.status.state === 'in') return false;
    return new Date(m.date).getTime() + 150 * 60000 < nowMs;
  }

  // stable 31-bit positive id for a (match, offset) pair
  function notifId(matchId, off) {
    const s = matchId + ':' + off;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 1) || 1;
  }

  function offsetLabel(off) {
    if (off === 0) return 'الآن';
    if (off < 0) return 'بدأت منذ ' + durationAr(-off);
    return 'بعد ' + durationAr(off);
  }
  function durationAr(min) {
    if (min % 1440 === 0) { const d = min / 1440; return d === 1 ? 'يوم' : d === 2 ? 'يومين' : d + ' أيام'; }
    if (min % 60 === 0) { const h = min / 60; return h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات'; }
    if (min > 60) return Math.floor(min / 60) + ' س و ' + (min % 60) + ' د';
    return min === 1 ? 'دقيقة' : min === 2 ? 'دقيقتين' : min + ' دقيقة';
  }

  // "باقي 3 أيام و 4 ساعات"
  function countdownAr(ms) {
    if (ms <= 0) return 'بدأت';
    const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
    const days = d === 0 ? '' : d === 1 ? 'يوم' : d === 2 ? 'يومين' : (d <= 10 ? d + ' أيام' : d + ' يوماً');
    const hrs = h === 0 ? '' : h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : h + ' ساعات';
    if (d > 0) return 'باقي ' + days + (hrs ? ' و ' + hrs : '');
    if (h > 0) return 'باقي ' + hrs + (mi ? ' و ' + mi + ' د' : '');
    return 'باقي ' + mi + ' دقيقة';
  }
  function daysLeft(dateIso, now) {
    const a = new Date(dateIso); const b = new Date(now == null ? Date.now() : now);
    const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((da - db) / 86400000);
  }

  // ---------- date parts in a time zone (for the Arabic sites, which use Cairo time)
  function partsInTz(dateIso, tz) {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const p = {}; for (const x of f.formatToParts(new Date(dateIso))) p[x.type] = x.value;
    return { y: +p.year, m: +p.month, d: +p.day, hh: p.hour === '24' ? '00' : p.hour, mm: p.minute };
  }

  // ---------- TV channel / commentator scraping helpers (work on raw HTML strings)
  const CHANNEL_RE = /(bein|ssc|ad\s?sports?|abu\s?dhabi|أبوظبي|ابوظبي|on\s?sports?|on\s?time|alkass|al\s?kass|الكأس|الكاس|shahid|شاهد|mbc|dubai\s?sports?|دبي الرياضية|sharjah|الشارقة|jordan\s?sports?|الأردن الرياضية|الاردن الرياضية|الأردنية|ksa\s?sports?|السعودية الرياضية|thmanyah|ثمانية|\btod\b|\bstc\b|nile|نايل|time\s?sports?|العراقية الرياضية|الكويت الرياضية|عمان الرياضية|البحرين الرياضية|qatar|starzplay|osn|sky\s?sports?|\btnt\b|dazn|\bespn\b|canal\+?|\brmc\b|sport\s?5|sport\s?1\b|charlton|ماكس|max\b|cbc|dmc|الحياة|الأولى|\bhd\b)/i;
  const NOT_NAME = /(تفاصيل|المزيد|لم تبدأ|انتهت|مباشر|الأسبوع|الجولة|دور|ملعب|استاد|إستاد|الدوري|كأس|بطولة|المدرب|ترتيب|الفريق|اللقاءات|أحداث|تقييم|نظرة|القناة|المعلق|تابع|إعلان|الأخبار)/;

  function decodeEntities(s) {
    return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
  }
  // HTML -> ordered list of visible text segments
  function textSegments(html) {
    const clean = String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ');
    return clean.split(/<[^>]*>/).map(s => decodeEntities(s).replace(/[‎‏]/g, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  }
  function cleanChannel(s) {
    return s.replace(/^[a-z]\s+(?=\S)/i, '').replace(/^[^\w؀-ۿ]+/, '').trim();
  }
  function looksLikeName(s) {
    return /^[؀-ۿ\s.]+$/.test(s) && s.length >= 5 && s.length <= 32 && s.split(/\s+/).length >= 2 && s.split(/\s+/).length <= 4 && !NOT_NAME.test(s);
  }

  // FilGoal match-list page -> [{id, url, text}] where text = decoded slug (contains both team names)
  function parseFilgoalList(html) {
    const out = []; const seen = new Set();
    const re = /href="(?:https?:\/\/www\.filgoal\.com)?\/matches\/(\d+)\/([^"#?]*)"/g;
    let mm;
    while ((mm = re.exec(html))) {
      const id = mm[1]; if (seen.has(id)) continue; seen.add(id);
      let slug = mm[2]; try { slug = decodeURIComponent(slug); } catch (e) { }
      slug = slug.replace(/^(overview|details)\//, '');
      out.push({ id, url: 'https://www.filgoal.com/matches/' + id + '/', text: slug.replace(/-/g, ' ') });
    }
    return out;
  }
  // FilGoal match page -> {channel, commentator}
  function parseFilgoalMatch(html) {
    const seg = textSegments(html);
    const dateRe = /^\d{1,2}\s+\S+\s+\d{4}\s+\d{1,2}:\d{2}$/;
    let i = seg.findIndex(s => dateRe.test(s));
    const res = { channel: '', commentator: '' };
    if (i < 0) return res;
    for (let k = i + 1; k < Math.min(seg.length, i + 5); k++) {
      const s = seg[k];
      if (!res.channel && CHANNEL_RE.test(s) && s.length < 40) { res.channel = cleanChannel(s); continue; }
      if (!res.commentator && looksLikeName(s)) { res.commentator = s; break; }
    }
    return res;
  }
  // Yallakora match-center page -> [{url, text, channel, time}]
  function parseYallakoraList(html) {
    const out = [];
    const re = /<a[^>]+href="([^"]*\/match\/\d+\/[^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
    let mm; const seen = new Set();
    while ((mm = re.exec(html))) {
      const href = mm[1].replace(/#.*$/, '');
      if (seen.has(href)) continue;
      const seg = textSegments(mm[2]);
      if (seg.length < 3) continue;            // skip the small "التفاصيل" links
      seen.add(href);
      let slug = href; try { slug = decodeURIComponent(href); } catch (e) { }
      let channel = '';
      for (const s of seg) { const c = cleanChannel(s); if (c && CHANNEL_RE.test(c) && c.length < 40 && !/:\d/.test(c)) { channel = c; break; } }
      const time = (seg.find(s => /^\d{1,2}:\d{2}$/.test(s)) || '');
      out.push({ url: href.startsWith('http') ? href : 'https://www.yallakora.com' + href, text: slug.replace(/[-/]/g, ' ') + ' ' + seg.join(' '), channel, time });
    }
    return out;
  }
  // pick the entry whose text mentions both teams (or one team + same time)
  function findSourceMatch(list, homeNames, awayNames, hhmm) {
    let best = null, bestScore = 0;
    for (const e of list) {
      const h = N.arContains(e.text, homeNames), a = N.arContains(e.text, awayNames);
      let score = (h ? 2 : 0) + (a ? 2 : 0);
      if (hhmm && e.time && e.time.padStart(5, '0') === hhmm) score += 1;
      if (score > bestScore) { best = e; bestScore = score; }
    }
    return bestScore >= 4 || (bestScore >= 3 && best && best.time) ? best : null;
  }

  const api = {
    parseEspnEvent, isWanted, inQuiet, isFinished, statusAr, parseSummary, mergeMatches, reminderPlan, notifId, offsetLabel, durationAr, countdownAr, daysLeft,
    partsInTz, textSegments, parseFilgoalList, parseFilgoalMatch, parseYallakoraList, findSourceMatch, CHANNEL_RE, looksLikeName,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MHMCore = api;
})(this);
