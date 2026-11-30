// English (as ESPN writes it) ↔ Arabic team names, plus Arabic normalisation helpers.
// Each row: [English name, Arabic name, ...extra Arabic spellings]
(function (root) {
  const ROWS = [
    // ---------- national teams: Arab world
    ['Jordan', 'الأردن', 'النشامى', 'منتخب الأردن'],
    ['Saudi Arabia', 'السعودية', 'المملكة العربية السعودية', 'منتخب السعودية'],
    ['Egypt', 'مصر', 'منتخب مصر'],
    ['Morocco', 'المغرب', 'منتخب المغرب'],
    ['Algeria', 'الجزائر'],
    ['Tunisia', 'تونس'],
    ['Libya', 'ليبيا'],
    ['Sudan', 'السودان'],
    ['Iraq', 'العراق'],
    ['Syria', 'سوريا', 'سورية'],
    ['Lebanon', 'لبنان'],
    ['Palestine', 'فلسطين'],
    ['Kuwait', 'الكويت'],
    ['Qatar', 'قطر'],
    ['Bahrain', 'البحرين'],
    ['United Arab Emirates', 'الإمارات', 'الامارات'],
    ['Oman', 'عمان', 'عُمان'],
    ['Yemen', 'اليمن'],
    ['Mauritania', 'موريتانيا'],
    ['Comoros', 'جزر القمر'],
    ['Djibouti', 'جيبوتي'],
    ['Somalia', 'الصومال'],
    // ---------- national teams: others
    ['Brazil', 'البرازيل'], ['Argentina', 'الأرجنتين', 'الارجنتين'], ['France', 'فرنسا'],
    ['Germany', 'ألمانيا', 'المانيا'], ['Spain', 'إسبانيا', 'اسبانيا'], ['England', 'إنجلترا', 'انجلترا'],
    ['Portugal', 'البرتغال'], ['Italy', 'إيطاليا', 'ايطاليا'], ['Netherlands', 'هولندا'],
    ['Belgium', 'بلجيكا'], ['Croatia', 'كرواتيا'], ['Uruguay', 'الأوروغواي', 'الاوروجواي'],
    ['Colombia', 'كولومبيا'], ['Mexico', 'المكسيك'], ['United States', 'الولايات المتحدة', 'أمريكا'],
    ['Canada', 'كندا'], ['Japan', 'اليابان'], ['South Korea', 'كوريا الجنوبية'], ['Australia', 'أستراليا', 'استراليا'],
    ['Iran', 'إيران', 'ايران'], ['Uzbekistan', 'أوزبكستان', 'اوزبكستان'], ['China PR', 'الصين'], ['China', 'الصين'],
    ['Senegal', 'السنغال'], ['Nigeria', 'نيجيريا'], ['Ghana', 'غانا'], ['Cameroon', 'الكاميرون'],
    ["Côte d'Ivoire", 'ساحل العاج', 'كوت ديفوار'], ['Ivory Coast', 'ساحل العاج'], ['Mali', 'مالي'],
    ['South Africa', 'جنوب أفريقيا'], ['Turkey', 'تركيا'], ['Türkiye', 'تركيا'], ['Switzerland', 'سويسرا'],
    ['Denmark', 'الدنمارك'], ['Sweden', 'السويد'], ['Norway', 'النرويج'], ['Poland', 'بولندا'],
    ['Austria', 'النمسا'], ['Serbia', 'صربيا'], ['Scotland', 'اسكتلندا'], ['Wales', 'ويلز'],
    ['Ukraine', 'أوكرانيا'], ['Greece', 'اليونان'], ['Chile', 'تشيلي'], ['Peru', 'بيرو'], ['Ecuador', 'الإكوادور'],
    ['Paraguay', 'باراغواي'], ['Venezuela', 'فنزويلا'], ['Indonesia', 'إندونيسيا'], ['Thailand', 'تايلاند'],
    ['Vietnam', 'فيتنام'], ['Malaysia', 'ماليزيا'], ['India', 'الهند'], ['Kyrgyzstan', 'قيرغيزستان'],
    ['Tajikistan', 'طاجيكستان'], ['Turkmenistan', 'تركمانستان'], ['North Korea', 'كوريا الشمالية'],
    ['Hong Kong', 'هونغ كونغ'], ['Singapore', 'سنغافورة'], ['Philippines', 'الفلبين'],
    // ---------- clubs: Spain
    ['Real Madrid', 'ريال مدريد', 'الريال'], ['Barcelona', 'برشلونة', 'البارسا'], ['Atlético Madrid', 'أتلتيكو مدريد', 'اتلتيكو مدريد'],
    ['Atletico Madrid', 'أتلتيكو مدريد'], ['Sevilla', 'إشبيلية', 'اشبيلية'], ['Real Betis', 'ريال بيتيس'], ['Valencia', 'فالنسيا'],
    ['Villarreal', 'فياريال'], ['Real Sociedad', 'ريال سوسيداد'], ['Athletic Club', 'أتلتيك بلباو', 'اتلتيك بيلباو'],
    ['Girona', 'جيرونا'], ['Celta Vigo', 'سيلتا فيغو'], ['Osasuna', 'أوساسونا'], ['Getafe', 'خيتافي'],
    ['Espanyol', 'إسبانيول'], ['Rayo Vallecano', 'رايو فاييكانو'], ['Mallorca', 'مايوركا'], ['Alavés', 'ألافيس'],
    // ---------- clubs: England
    ['Manchester City', 'مانشستر سيتي'], ['Manchester United', 'مانشستر يونايتد'], ['Liverpool', 'ليفربول'],
    ['Arsenal', 'أرسنال', 'ارسنال', 'آرسنال'], ['Chelsea', 'تشيلسي'], ['Tottenham Hotspur', 'توتنهام'],
    ['Newcastle United', 'نيوكاسل يونايتد', 'نيوكاسل'], ['Aston Villa', 'أستون فيلا', 'استون فيلا'],
    ['West Ham United', 'وست هام يونايتد', 'وست هام'], ['Brighton & Hove Albion', 'برايتون'], ['Everton', 'إيفرتون'],
    ['Nottingham Forest', 'نوتنغهام فورست', 'نوتنجهام فورست'], ['Crystal Palace', 'كريستال بالاس'], ['Fulham', 'فولهام'],
    ['Wolverhampton Wanderers', 'وولفرهامبتون'], ['Brentford', 'برينتفورد'], ['AFC Bournemouth', 'بورنموث'], ['Leeds United', 'ليدز يونايتد'],
    ['Sunderland', 'سندرلاند'], ['Burnley', 'بيرنلي'], ['Leicester City', 'ليستر سيتي'],
    // ---------- clubs: Italy
    ['Juventus', 'يوفنتوس'], ['Internazionale', 'إنتر ميلان', 'انتر ميلان', 'الإنتر'], ['Inter Milan', 'إنتر ميلان'],
    ['AC Milan', 'ميلان', 'إيه سي ميلان'], ['Napoli', 'نابولي'], ['AS Roma', 'روما'], ['Roma', 'روما'], ['Lazio', 'لاتسيو'],
    ['Atalanta', 'أتالانتا'], ['Fiorentina', 'فيورنتينا'], ['Bologna', 'بولونيا'], ['Torino', 'تورينو'], ['Como', 'كومو'],
    // ---------- clubs: Germany
    ['Bayern Munich', 'بايرن ميونخ', 'البايرن'], ['Borussia Dortmund', 'بوروسيا دورتموند', 'دورتموند'],
    ['Bayer Leverkusen', 'باير ليفركوزن', 'ليفركوزن'], ['RB Leipzig', 'لايبزيغ', 'لايبزج'], ['Eintracht Frankfurt', 'آينتراخت فرانكفورت'],
    ['VfB Stuttgart', 'شتوتغارت'], ['Borussia Mönchengladbach', 'بوروسيا مونشنغلادباخ'], ['SC Freiburg', 'فرايبورغ', 'فرايبورج'],
    // ---------- clubs: France & others
    ['Paris Saint-Germain', 'باريس سان جيرمان', 'سان جيرمان'], ['Marseille', 'مارسيليا'], ['Lyon', 'ليون'], ['Monaco', 'موناكو'],
    ['Lille', 'ليل'], ['Nice', 'نيس'], ['Lens', 'لانس'],
    ['Benfica', 'بنفيكا'], ['FC Porto', 'بورتو'], ['Sporting CP', 'سبورتينغ لشبونة'], ['Ajax Amsterdam', 'أياكس'], ['Ajax', 'أياكس'],
    ['PSV Eindhoven', 'آيندهوفن', 'بي إس في'], ['PSV', 'آيندهوفن'], ['Feyenoord', 'فينورد'],
    ['Galatasaray', 'غلطة سراي', 'جالاتاسراي'], ['Fenerbahce', 'فنربخشة', 'فنرباهتشي'], ['Besiktas', 'بشكتاش'],
    ['Celtic', 'سيلتيك'], ['Rangers', 'رينجرز'], ['Inter Miami CF', 'إنتر ميامي'],
    // ---------- clubs: Saudi Arabia
    ['Al Hilal', 'الهلال'], ['Al Nassr', 'النصر'], ['Al Ittihad', 'الاتحاد'], ['Al Ahli', 'الأهلي السعودي'],
    ['Al Shabab', 'الشباب'], ['Al Ettifaq', 'الاتفاق'], ['Al Taawoun', 'التعاون'], ['Al Fateh', 'الفتح'],
    ['Al Qadsiah', 'القادسية'], ['Al Fayha', 'الفيحاء'], ['Al Khaleej', 'الخليج'], ['Al Riyadh', 'الرياض'],
    // ---------- clubs: Egypt / North Africa
    ['Al Ahly', 'الأهلي', 'الأهلي المصري'], ['Zamalek', 'الزمالك'], ['Pyramids FC', 'بيراميدز'], ['Pyramids', 'بيراميدز'],
    ['Al Masry', 'المصري'], ['Ismaily', 'الإسماعيلي'], ['Wydad AC', 'الوداد', 'الوداد البيضاوي'], ['Raja Casablanca', 'الرجاء', 'الرجاء البيضاوي'],
    ['Esperance de Tunis', 'الترجي', 'الترجي التونسي'], ['Club Africain', 'الإفريقي'], ['Etoile du Sahel', 'النجم الساحلي'],
    ['CR Belouizdad', 'شباب بلوزداد'], ['MC Alger', 'مولودية الجزائر'], ['RS Berkane', 'نهضة بركان'], ['AS FAR', 'الجيش الملكي'],
    ['Mamelodi Sundowns', 'صن داونز', 'ماميلودي صن داونز'],
    // ---------- clubs: Jordan / Gulf / Iraq
    ['Al Faisaly', 'الفيصلي'], ['Al Wehdat', 'الوحدات'], ['Al Hussein', 'الحسين إربد', 'الحسين'], ['Al Ramtha', 'الرمثا'],
    ['Al Salt', 'السلط'], ['Shabab Al Ordon', 'شباب الأردن'], ['Al Jazeera (JOR)', 'الجزيرة الأردني'],
    ['Al Sadd', 'السد'], ['Al Duhail', 'الدحيل'], ['Al Rayyan', 'الريان'], ['Al Gharafa', 'الغرافة'], ['Al Arabi', 'العربي'],
    ['Al Ain', 'العين'], ['Al Wahda', 'الوحدة'], ['Shabab Al Ahli', 'شباب الأهلي'], ['Sharjah', 'الشارقة'], ['Al Jazira', 'الجزيرة'],
    ['Al Shorta', 'الشرطة'], ['Al Zawraa', 'الزوراء'], ['Al Quwa Al Jawiya', 'القوة الجوية'],
  ];

  // Arabic normalisation: unify alef forms, ta marbuta, alef maqsura, strip diacritics/tatweel/"ال" prefixes
  function normAr(s) {
    if (!s) return '';
    return String(s)
      .replace(/[ً-ٰٟـ]/g, '')      // harakat + tatweel
      .replace(/[إأآٱ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[‎‏‪-‮]/g, '')
      .replace(/[-_.،,()]/g, ' ')
      .replace(/(^|\s)(نادي|منتخب|فريق)\s+/g, '$1')
      .replace(/(^|\s)ال(?=\S{2,})/g, '$1')               // drop "ال"
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }
  function normEn(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/\b(fc|cf|sc|ac|afc|club|de|cd)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const enToAr = {};      // normEn(english) -> [arabic names]
  const arToEn = {};      // normAr(arabic) -> english
  for (const [en, ...ar] of ROWS) {
    const k = normEn(en);
    enToAr[k] = (enToAr[k] || []).concat(ar);
    for (const a of ar) if (!arToEn[normAr(a)]) arToEn[normAr(a)] = en;
  }

  const isArabic = s => /[؀-ۿ]/.test(s || '');

  // Arabic names for an English team name (best first)
  function arabicNames(en) { return enToAr[normEn(en)] ? enToAr[normEn(en)].slice() : []; }
  function arabicName(en) { const a = arabicNames(en); return a.length ? a[0] : ''; }

  // Arabic search text -> English query candidates
  function englishForArabic(q) {
    const n = normAr(q);
    if (!n) return [];
    const out = [];
    if (arToEn[n]) out.push(arToEn[n]);
    for (const [k, en] of Object.entries(arToEn)) {
      if (out.length >= 6) break;
      if (k !== n && (k.startsWith(n) || k.includes(n))) if (!out.includes(en)) out.push(en);
    }
    return out;
  }

  // Does Arabic text `hay` contain the team (any of its Arabic spellings)?
  function arContains(hay, names) {
    const h = ' ' + normAr(hay) + ' ';
    return (names || []).some(nm => {
      const n = normAr(nm);
      return n && h.includes(' ' + n + ' ');
    });
  }

  const api = { ROWS, normAr, normEn, isArabic, arabicNames, arabicName, englishForArabic, arContains };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MHMNames = api;
})(this);
