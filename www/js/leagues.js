// Competitions (ESPN slugs) with Arabic names.
// type: 'club' = club leagues/cups, 'nat' = national-team competitions.
// scan: tournaments whose whole fixture list is scanned for favourite-vs-favourite matches.
(function (root) {
  const LEAGUES = [
    // ---- national teams
    { slug: 'fifa.world', ar: 'كأس العالم', type: 'nat', scan: true },
    { slug: 'fifa.worldq.afc', ar: 'تصفيات كأس العالم - آسيا', type: 'nat', scan: true },
    { slug: 'fifa.worldq.caf', ar: 'تصفيات كأس العالم - أفريقيا', type: 'nat', scan: true },
    { slug: 'fifa.worldq.uefa', ar: 'تصفيات كأس العالم - أوروبا', type: 'nat', scan: true },
    { slug: 'fifa.worldq.conmebol', ar: 'تصفيات كأس العالم - أمريكا الجنوبية', type: 'nat', scan: true },
    { slug: 'afc.asian.cup', ar: 'كأس آسيا', type: 'nat', scan: true },
    { slug: 'afc.asian.cupq', ar: 'تصفيات كأس آسيا', type: 'nat', scan: true },
    { slug: 'fifa.arab', ar: 'كأس العرب', type: 'nat', scan: true },
    { slug: 'gulf.cup', ar: 'كأس الخليج', type: 'nat', scan: true },
    { slug: 'caf.nations', ar: 'كأس أمم أفريقيا', type: 'nat', scan: true },
    { slug: 'caf.nations_qual', ar: 'تصفيات أمم أفريقيا', type: 'nat', scan: true },
    { slug: 'uefa.euro', ar: 'كأس أمم أوروبا', type: 'nat', scan: true },
    { slug: 'uefa.nations', ar: 'دوري الأمم الأوروبية', type: 'nat', scan: true },
    { slug: 'conmebol.america', ar: 'كوبا أمريكا', type: 'nat', scan: true },
    { slug: 'fifa.friendly', ar: 'مباريات ودية دولية', type: 'nat', scan: true },
    { slug: 'fifa.olympics', ar: 'الألعاب الأولمبية', type: 'nat', scan: false },
    // ---- clubs: Europe
    { slug: 'eng.1', ar: 'الدوري الإنجليزي الممتاز', type: 'club' },
    { slug: 'esp.1', ar: 'الدوري الإسباني', type: 'club' },
    { slug: 'ita.1', ar: 'الدوري الإيطالي', type: 'club' },
    { slug: 'ger.1', ar: 'الدوري الألماني', type: 'club' },
    { slug: 'fra.1', ar: 'الدوري الفرنسي', type: 'club' },
    { slug: 'por.1', ar: 'الدوري البرتغالي', type: 'club' },
    { slug: 'ned.1', ar: 'الدوري الهولندي', type: 'club' },
    { slug: 'tur.1', ar: 'الدوري التركي', type: 'club' },
    { slug: 'bel.1', ar: 'الدوري البلجيكي', type: 'club' },
    { slug: 'sco.1', ar: 'الدوري الاسكتلندي', type: 'club' },
    { slug: 'eng.2', ar: 'دوري الدرجة الأولى الإنجليزي', type: 'club' },
    { slug: 'uefa.champions', ar: 'دوري أبطال أوروبا', type: 'club', scan: true },
    { slug: 'uefa.europa', ar: 'الدوري الأوروبي', type: 'club', scan: true },
    { slug: 'uefa.europa.conf', ar: 'دوري المؤتمر الأوروبي', type: 'club', scan: true },
    { slug: 'uefa.super_cup', ar: 'كأس السوبر الأوروبي', type: 'club', scan: true },
    { slug: 'eng.fa', ar: 'كأس الاتحاد الإنجليزي', type: 'club', scan: true },
    { slug: 'eng.league_cup', ar: 'كأس الرابطة الإنجليزية', type: 'club', scan: true },
    { slug: 'esp.copa_del_rey', ar: 'كأس ملك إسبانيا', type: 'club', scan: true },
    { slug: 'esp.super_cup', ar: 'كأس السوبر الإسباني', type: 'club', scan: true },
    { slug: 'ita.coppa_italia', ar: 'كأس إيطاليا', type: 'club', scan: true },
    { slug: 'ita.super_cup', ar: 'كأس السوبر الإيطالي', type: 'club', scan: true },
    { slug: 'ger.dfb_pokal', ar: 'كأس ألمانيا', type: 'club', scan: true },
    { slug: 'fra.coupe_de_france', ar: 'كأس فرنسا', type: 'club', scan: true },
    { slug: 'fifa.cwc', ar: 'كأس العالم للأندية', type: 'club', scan: true },
    { slug: 'club.friendly', ar: 'مباريات ودية - أندية', type: 'club', scan: true },
    // ---- clubs: Arab / Asia / Africa
    { slug: 'ksa.1', ar: 'الدوري السعودي للمحترفين', type: 'club' },
    { slug: 'ksa.kings.cup', ar: 'كأس خادم الحرمين الشريفين', type: 'club', scan: true },
    { slug: 'egy.1', ar: 'الدوري المصري', type: 'club' },
    { slug: 'mar.1', ar: 'الدوري المغربي', type: 'club' },
    { slug: 'tun.1', ar: 'الدوري التونسي', type: 'club' },
    { slug: 'alg.1', ar: 'الدوري الجزائري', type: 'club' },
    { slug: 'qat.1', ar: 'دوري نجوم قطر', type: 'club' },
    { slug: 'uae.1', ar: 'الدوري الإماراتي', type: 'club' },
    { slug: 'jor.1', ar: 'الدوري الأردني للمحترفين', type: 'club' },
    { slug: 'afc.champions', ar: 'دوري أبطال آسيا للنخبة', type: 'club', scan: true },
    { slug: 'afc.cup', ar: 'دوري أبطال آسيا 2', type: 'club', scan: true },
    { slug: 'caf.champions', ar: 'دوري أبطال أفريقيا', type: 'club', scan: true },
    { slug: 'caf.confed', ar: 'كأس الكونفدرالية الأفريقية', type: 'club', scan: true },
    // ---- clubs: Americas
    { slug: 'usa.1', ar: 'الدوري الأمريكي', type: 'club' },
    { slug: 'bra.1', ar: 'الدوري البرازيلي', type: 'club' },
    { slug: 'arg.1', ar: 'الدوري الأرجنتيني', type: 'club' },
    { slug: 'mex.1', ar: 'الدوري المكسيكي', type: 'club' },
    { slug: 'conmebol.libertadores', ar: 'كوبا ليبرتادوريس', type: 'club', scan: true },
  ];
  const bySlug = {};
  for (const l of LEAGUES) bySlug[l.slug] = l;
  const api = { LEAGUES, leagueAr: (slug, fallback) => (bySlug[slug] && bySlug[slug].ar) || fallback || slug };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MHMLeagues = api;
})(this);
