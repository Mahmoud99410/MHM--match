// Node tests for the pure logic (run in CI before building the APK)
const assert = require('assert');
const C = require('../www/js/core.js');
const N = require('../www/js/names.js');
const L = require('../www/js/leagues.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('✓', name); };

t('arabic normalisation', () => {
  assert.strictEqual(N.normAr('أتلتيكو مدريد'), N.normAr('اتلتيكو مدريد'));
  assert.strictEqual(N.normAr('الأهلي'), 'اهلي');
  assert.strictEqual(N.normAr('منتخب الأردن'), 'اردن');
});
t('arabic search -> english', () => {
  assert.ok(N.englishForArabic('الاردن').includes('Jordan'));
  assert.ok(N.englishForArabic('ريال').includes('Real Madrid'));
  assert.ok(N.englishForArabic('السعوديه').includes('Saudi Arabia'));
});
t('english -> arabic', () => {
  assert.strictEqual(N.arabicName('Barcelona'), 'برشلونة');
  assert.strictEqual(N.arabicName('Atlético Madrid'), 'أتلتيكو مدريد');
});

const ev = {
  id: '401931515', date: '2027-01-02T15:00Z', timeValid: true,
  competitions: [{ competitors: [
    { id: '655', homeAway: 'home', team: { id: '655', displayName: 'Saudi Arabia', logos: [{ href: 'x.png' }] } },
    { id: '2917', homeAway: 'away', team: { id: '2917', displayName: 'Jordan', logos: [{ href: 'y.png' }] } },
  ], broadcasts: [{ media: { shortName: 'ESPN+' } }], status: { type: { state: 'pre' } } }],
  league: { slug: 'fifa.friendly', name: 'International Friendly' },
};
const m = C.parseEspnEvent(ev);
t('parse ESPN event', () => {
  assert.strictEqual(m.home.name, 'Saudi Arabia');
  assert.strictEqual(m.away.id, '2917');
  assert.deepStrictEqual(m.broadcasts, ['ESPN+']);
  assert.strictEqual(m.league.slug, 'fifa.friendly');
});
t('favourite filter: both vs any', () => {
  assert.ok(C.isWanted(m, new Set(['655', '2917']), 'both'));
  assert.ok(!C.isWanted(m, new Set(['2917']), 'both'));
  assert.ok(C.isWanted(m, new Set(['2917']), 'any'));
});
t('reminder plan', () => {
  const now = new Date('2027-01-01T00:00Z').getTime();
  const plan = C.reminderPlan(m, { offsets: [2880, 1440, 60, 0], repeatCount: 2, repeatEvery: 5 }, now);
  // 2 days before is already past -> dropped
  assert.deepStrictEqual(plan.map(p => p.off), [1440, 60, 0, -5, -10]);
  assert.strictEqual(new Set(plan.map(p => C.notifId(m.id, p.off))).size, plan.length);
});
t('quiet hours + finished', () => {
  const at = new Date(2027, 0, 2, 3, 0).getTime();
  assert.ok(C.inQuiet(at, { on: true, from: '01:00', to: '07:00' }));
  assert.ok(C.inQuiet(at, { on: true, from: '23:00', to: '07:00' }));
  assert.ok(!C.inQuiet(at, { on: false, from: '01:00', to: '07:00' }));
  const now = new Date('2027-01-02T18:00Z').getTime();
  assert.ok(C.isFinished(m, now));                         // 3h after kick-off, no status
  assert.ok(!C.isFinished({ ...m, status: { state: 'in' } }, now));
  assert.ok(C.isFinished({ ...m, status: { state: 'post', completed: true } }, new Date('2027-01-02T15:30Z').getTime()));
});
t('live status + summary parsing', () => {
  assert.strictEqual(C.statusAr({ name: 'STATUS_HALFTIME', state: 'in' }), 'استراحة بين الشوطين');
  assert.strictEqual(C.statusAr({ name: 'STATUS_FIRST_HALF', state: 'in' }), 'الشوط الأول');
  assert.strictEqual(C.statusAr({ name: 'STATUS_FULL_TIME', state: 'post' }), 'انتهت');
  const s = C.parseSummary({
    header: { competitions: [{ competitors: [{ homeAway: 'home', id: '86', score: '2' }, { homeAway: 'away', id: '83', score: '1' }], status: { displayClock: "67'", period: 2, type: { state: 'in', name: 'STATUS_SECOND_HALF' } } }] },
    keyEvents: [{ type: { type: 'goal' }, scoringPlay: true, clock: { displayValue: "12'" }, team: { id: '86' }, participants: [{ athlete: { displayName: 'Mbappé' } }] },
      { type: { type: 'yellow-card' }, clock: { displayValue: "30'" }, team: { id: '83' }, participants: [{ athlete: { displayName: 'Pedri' } }] }],
    boxscore: { teams: [{ team: { id: '86' }, statistics: [{ name: 'possessionPct', displayValue: '55' }] }, { team: { id: '83' }, statistics: [{ name: 'possessionPct', displayValue: '45' }] }] },
  });
  assert.strictEqual(s.status.clock, "67'");
  assert.strictEqual(s.home.score, '2');
  assert.deepStrictEqual(s.events.map(e => e.kind), ['goal', 'yellow']);
  assert.strictEqual(s.stats[0].byTeam['83'], '45');
});
t('countdown text', () => {
  assert.strictEqual(C.countdownAr((3 * 1440 + 4 * 60) * 60000), 'باقي 3 أيام و 4 ساعات');
  assert.strictEqual(C.countdownAr(90 * 60000), 'باقي ساعة و 30 د');
  assert.strictEqual(C.durationAr(2880), 'يومين');
});
t('cairo date parts', () => {
  const p = C.partsInTz('2026-12-02T18:00Z', 'Africa/Cairo');
  assert.strictEqual(p.d, 2); assert.strictEqual(p.hh, '20');
});

const filgoalList = `<a href="/matches/375702/مباراة-ريال-سوسيداد-ريال-مدريد-في-الدوري-الإسباني"><strong>ريال سوسيداد</strong></a>
<a href="/matches/375699/%D9%85%D8%A8%D8%A7%D8%B1%D8%A7%D8%A9-%D8%A8%D8%B1%D8%B4%D9%84%D9%88%D9%86%D8%A9-%D8%A3%D8%AA%D9%84%D8%AA%D9%8A%D9%83%D9%88-%D9%85%D8%AF%D8%B1%D9%8A%D8%AF-%D9%81%D9%8A-%D8%A7%D9%84%D8%AF%D9%88%D8%B1%D9%8A-%D8%A7%D9%84%D8%A5%D8%B3%D8%A8%D8%A7%D9%86%D9%8A">x</a>`;
t('filgoal list + matching', () => {
  const list = C.parseFilgoalList(filgoalList);
  assert.strictEqual(list.length, 2);
  const hit = C.findSourceMatch(list, N.arabicNames('Barcelona'), N.arabicNames('Atlético Madrid'));
  assert.ok(hit && hit.id === '375699');
  const hit2 = C.findSourceMatch(list, N.arabicNames('Real Sociedad'), N.arabicNames('Real Madrid'));
  assert.ok(hit2 && hit2.id === '375702');
  assert.strictEqual(C.findSourceMatch(list, N.arabicNames('Arsenal'), N.arabicNames('Chelsea')), null);
});
t('filgoal match page -> channel + commentator', () => {
  const html = `<div class="info"><div><img src="a.svg">أنويتا (إسبانيا)</div><div><img src="b.svg">02 ديسمبر 2026 20:00</div>
  <div><img src="c.svg">beIN SPORTS 1 HD</div><div><img src="d.svg">خليل البلوشي</div></div><ul><li>نظرة عامة</li></ul>`;
  assert.deepStrictEqual(C.parseFilgoalMatch(html), { channel: 'beIN SPORTS 1 HD', commentator: 'خليل البلوشي' });
  const noComm = `<div>02 ديسمبر 2026 20:00</div><div>نظرة عامة</div>`;
  assert.deepStrictEqual(C.parseFilgoalMatch(noComm), { channel: '', commentator: '' });
});
t('yallakora list -> channel', () => {
  const html = `<a href="/epl/3033/match/113719/%d9%83%d9%88%d9%81%d9%86%d8%aa%d8%b1%d9%8a-%d8%b3%d9%8a%d8%aa%d9%8a#MC"><div class="channel"><span>z</span> beIN SPORTS 1</div><div>الأسبوع الثالث عشر</div><div>لم تبدأ</div><p>كوفنتري سيتي</p><span>22:00</span><p>إيبسويتش تاون</p></a><a href="/epl/3033/match/113719/x">التفاصيل</a>`;
  const list = C.parseYallakoraList(html);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].channel, 'beIN SPORTS 1');
  assert.strictEqual(list[0].time, '22:00');
});
t('leagues table', () => {
  assert.ok(L.LEAGUES.length > 40);
  assert.strictEqual(L.leagueAr('esp.1'), 'الدوري الإسباني');
});
console.log(`\n${n} tests passed`);
