/**
 * Career Uttsav "You Stood Out" follow-up: WhatsApp (Gupshup template) + email, one per student,
 * for the game they scored highest in.
 *
 * Lives in the same Apps Script project as Code.gs (the sheet sync). Add it as a second file
 * (Extensions > Apps Script > + > Script, name it StoodOut), paste this, save.
 * It only READS the Players and Scores tabs and writes its own tab, "Stood Out sends".
 *
 * Run these from the Apps Script editor (function dropdown > Run):
 *   so_checkSetup      checks the Gupshup settings and the info@ssei.co.in alias. Sends nothing.
 *   so_buildList       fills the "Stood Out sends" tab: who gets which game. Sends nothing.
 *   so_testOne         sends ONE WhatsApp + ONE email (Crisis Room) to CONFIG.TEST_PHONE / TEST_EMAIL.
 *   so_testToMe        sends all 6 emails to you and all 6 WhatsApps to CONFIG.TEST_PHONE.
 *   so_scheduleAt7pm   sends to everyone at 19:00 IST today (rebuilds the list first).
 *   so_cancelSchedule  cancels that.
 *   so_sendNow         sends to everyone right now.
 *
 * Rules (from the "You Stood Out" doc v2):
 *   - best game = highest Points (out of 100) among the student's counted plays;
 *     tie = the game they played first.
 *   - students only; removed players and removed scores are skipped.
 *   - every row is marked Sent / Failed, so running it again never sends twice.
 *     To stop one person, set "Send?" to No in the tab before 7 PM.
 */

var CONFIG = {
  FROM: 'info@ssei.co.in',            // must be a "Send mail as" alias on the account that runs this
  FROM_NAME: 'Team SSEI',
  STUDENTS_ONLY: true,
  REQUIRE_CONSENT: true,               // only players with Consent = Yes on the Players tab
  SEND_WHATSAPP: true,
  SEND_EMAIL: true,
  TEST_PHONE: '9831035380',            // Raghav's mobile, for so_testOne / so_testToMe
  TEST_EMAIL: 'raghavkajaria@ssei.co.in',
  // Banner. Email: Drive file ID of the image (shown at the top of every email).
  EMAIL_BANNER_DRIVE_ID: '1PgHO4Y24UjD3lo6YhieiPfptNw5zZyHP',   // "Career Uttsav - Stood Out email banner.jpg" in Raghav's Drive
  // WhatsApp: ONLY if the Gupshup templates were approved with an IMAGE header. Public https link to the image.
  WA_HEADER_IMAGE_URL: '',
  SEND_AT_HOUR_IST: 19,
  TAB: 'Stood Out sends'
};
// Gupshup login: Project Settings > Script properties:
//   GUPSHUP_API_KEY   the API key (Gupshup dashboard, or website CMS > Communications Settings)
//   GUPSHUP_SOURCE    the WhatsApp sending number with country code, e.g. 9198xxxxxxxx
//   GUPSHUP_APP_NAME  the Gupshup app name

var GAMES = {
  'The Crisis Room': {
    template: 'b6b24b05-715d-4b70-a297-f9e1f6d89bcc', career: 'Financial Risk Manager (FRM)',
    subject: '{name}, you stood out in The Crisis Room 🚨',
    body: [
      'We kept an eye on how you played across all the games, and one stood out: The Crisis Room. An earthquake, a flood, a hacked account… everyone was looking at you to decide, and you kept your cool. Most people panic. You didn’t.',
      '**Your career match: Financial Risk Manager (FRM)**',
      'In simple words, FRMs protect a bank’s money when things go wrong, like a market crash or a cyber attack. Think of them as the bank’s bodyguards. Staying calm and making the smart call under pressure is the heart of the job, and you’ve already shown you have it.'
    ]
  },
  'Brands in Disguise': {
    template: 'de1acc5b-d363-42ba-9f27-b28f8c800316', career: 'CFA (Chartered Financial Analyst)',
    subject: '{name}, you stood out in Brands in Disguise 🕵️',
    body: [
      'We kept an eye on how you played across all the games, and one stood out: Brands in Disguise. Most people need to see the whole logo. You needed a tiny corner. That’s not luck. It’s an eye for patterns.',
      '**Your career match: CFA (Chartered Financial Analyst)**',
      'Every logo you spotted (the apps you use, the snacks you buy, the shoes you wear) is a company. CFAs are the people who study these companies and decide which ones are worth investing in. It’s one of the most respected finance qualifications in the world, and it’s something you can start working towards in college.'
    ]
  },
  'Around the World in Price Tags': {
    template: 'c22f89a9-99c9-4d64-a7f7-433609a87536', career: 'ACCA',
    subject: '{name}, you stood out in Around the World in Price Tags 🌍',
    body: [
      'We kept an eye on how you played across all the games, and one stood out: Around the World in Price Tags. The same iPhone costs different amounts in every country, and you guessed close. You already get that money works differently around the world.',
      '**Your career match: ACCA**',
      'ACCA is a global accounting qualification accepted in more than 180 countries. Think of it as a passport for your career: India, Dubai, London, Singapore. And here’s the best part: it’s one of the rare qualifications you can start right after school, so you’d be ahead of the curve before college even begins.'
    ]
  },
  'Read Between the Emojis': {
    template: '0896521e-b19d-4e2d-9627-48b820e5cedf', career: 'Chartered Accountant (CA)',
    subject: '{name}, you stood out in Read Between the Emojis 🧩',
    body: [
      'We kept an eye on how you played across all the games, and one stood out: Read Between the Emojis. Three little emojis, and you got the full picture. You didn’t just look at what was on the screen; you understood what it meant.',
      '**Your career match: Chartered Accountant (CA)**',
      'A company’s accounts are a bit like those emojis: on the surface, just numbers. A CA reads them and sees the full story. Is the company really making money? Is something being hidden? Every company needs a CA, which is why it’s one of India’s most trusted careers. You can even register for CA right after Class 10, so it’s a path you can start early.'
    ]
  },
  'Too Good to Be True': {
    template: 'f361af2d-dedc-4495-9cd5-06d2ec4bed73', career: 'Financial Analyst',
    subject: '{name}, you stood out in Too Good to Be True 🧢',
    body: [
      'We kept an eye on how you played across all the games, and one stood out: Too Good to Be True. “Double your money in a week”? Not on your watch. You called out the cap again and again.',
      '**Your career match: Financial Analyst**',
      'Financial analysts are the fact-checkers of the money world. Every day they hear claims like “this company will be huge” or “this can’t fail”, and their job is to check whether it’s actually true before anyone puts money in. You already have the most important part: you don’t believe something just because it sounds good.'
    ]
  },
  'Rocket or Crash?': {
    template: '0060bb4a-0684-4e94-b87a-42d64bd01e76', career: 'Financial Modelling',
    subject: '{name}, you stood out in Rocket or Crash? 🚀',
    body: [
      'We kept an eye on how you played across all the games, and one stood out: Rocket or Crash? News flash, 12 seconds, BUY or SELL, and your instinct was on point. You already sense how news moves money, and that takes most people years.',
      '**Your career match: Financial Modelling**',
      'Professionals don’t just guess “up” or “down”; they work out by how much. That’s financial modelling. It’s like building a game simulator for a company in Excel: change one thing (a new product, a bad headline) and see what happens to its value. It’s one of the most wanted skills at banks and investment firms.'
    ]
  }
};
var EMAIL_OPEN = 'Thank you for playing at the SSEI stall at Career Uttsav!';
var EMAIL_CLOSE = [
  'We know your board exams are coming up, so right now, just focus on those. That’s what matters most at the moment.',
  'After your boards, whenever you feel like you want some guidance about your career (which stream, which course or which path to take), you can always reach out to us for counselling. Just reply to this email. SSEI is your one-stop place for a career in finance, and we’re always available.',
  'All the very best for your board exams!',
  'Team SSEI'
];

var COLS = ['Code', 'Name', 'First name', 'Phone', 'Email', 'Best game', 'Points', 'Played at', 'Career match',
  'Send?', 'WhatsApp', 'Email status', 'Note'];

// ---------- entry points ----------

function so_checkSetup() {
  var problems = setupProblems_();
  Logger.log(problems.length ? 'NOT READY:\n- ' + problems.join('\n- ') : 'All set: Gupshup settings present, alias ' + CONFIG.FROM + ' found.');
}

function so_buildList() {
  var n = buildList_();
  Logger.log('Tab "' + CONFIG.TAB + '": ' + n.yes + ' eligible (' + n.dup + ' of them full duplicates, nothing sent to those), '
    + n.no + ' not sent (see the Note column).');
}

/** One WhatsApp + one email (The Crisis Room) to CONFIG.TEST_PHONE / TEST_EMAIL. Result in the log. */
function so_testOne() {
  var game = 'The Crisis Room';
  Logger.log('Email: ' + sendEmail_(CONFIG.TEST_EMAIL, 'Raghav', game));
  Logger.log('WhatsApp: ' + sendWhatsApp_(CONFIG.TEST_PHONE, 'Raghav', game));
}

/** Only the WhatsApp part of so_testOne. */
function so_testWhatsApp() {
  Logger.log('WhatsApp: ' + sendWhatsApp_(CONFIG.TEST_PHONE, 'Raghav', 'The Crisis Room'));
}

function so_testToMe() {
  var me = CONFIG.TEST_EMAIL || Session.getActiveUser().getEmail();
  Object.keys(GAMES).forEach(function (game) {
    if (CONFIG.SEND_EMAIL) Logger.log(game + ' email: ' + sendEmail_(me, 'Raghav', game));
    if (CONFIG.SEND_WHATSAPP && CONFIG.TEST_PHONE) Logger.log(game + ' WhatsApp: ' + sendWhatsApp_(CONFIG.TEST_PHONE, 'Raghav', game));
  });
  if (!CONFIG.TEST_PHONE) Logger.log('No WhatsApp test: set CONFIG.TEST_PHONE.');
}

function so_scheduleAt7pm() {
  var problems = setupProblems_();
  if (problems.length) throw new Error('Fix first:\n- ' + problems.join('\n- '));
  so_cancelSchedule();
  var day = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  var hh = ('0' + CONFIG.SEND_AT_HOUR_IST).slice(-2);
  var at = new Date(day + 'T' + hh + ':00:00+05:30');
  if (at.getTime() < Date.now()) throw new Error('It is already past ' + hh + ':00 IST. Use so_sendNow.');
  ScriptApp.newTrigger('so_sendNow').timeBased().at(at).create();
  var n = buildList_();
  Logger.log('Scheduled for ' + at + '. Right now ' + n.yes + ' would get it; the list is rebuilt at send time.');
}

function so_cancelSchedule() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'so_sendNow') ScriptApp.deleteTrigger(t);
  });
}

function so_sendNow() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('Another send is already running.'); return; }
  try {
    so_cancelSchedule();
    var problems = setupProblems_();
    if (problems.length) throw new Error('Not sent:\n- ' + problems.join('\n- '));
    buildList_();
    var sheet = SpreadsheetApp.getActive().getSheetByName(CONFIG.TAB);
    var data = sheet.getDataRange().getValues();
    var c = index_(data[0]);
    var started = Date.now(), sent = 0, failed = 0;
    for (var i = 1; i < data.length; i++) {
      if (Date.now() - started > 4.5 * 60 * 1000) {          // Apps Script stops at 6 min: carry on in a minute
        ScriptApp.newTrigger('so_sendNow').timeBased().after(60 * 1000).create();
        Logger.log('Time limit near; continuing in 1 minute.');
        return;
      }
      var r = data[i];
      if (String(r[c['Send?']]).toLowerCase() !== 'yes') continue;
      var first = r[c['First name']], game = r[c['Best game']];
      if (CONFIG.SEND_WHATSAPP && !/^(Sent|Skipped)/.test(r[c['WhatsApp']])) {
        var w = sendWhatsApp_(r[c['Phone']], first, game);
        sheet.getRange(i + 1, c['WhatsApp'] + 1).setValue(w);
        /^Sent/.test(w) ? sent++ : failed++;
      }
      if (CONFIG.SEND_EMAIL && !/^(Sent|Skipped)/.test(r[c['Email status']])) {
        var e = sendEmail_(r[c['Email']], first, game);
        sheet.getRange(i + 1, c['Email status'] + 1).setValue(e);
        /^Sent/.test(e) ? sent++ : failed++;
      }
    }
    Logger.log('Done: ' + sent + ' sent, ' + failed + ' failed (see the tab).');
  } finally {
    lock.releaseLock();
  }
}

// ---------- the list ----------

function buildList_() {
  var book = SpreadsheetApp.getActive();
  var players = rows_(book, 'Players'), scores = rows_(book, 'Scores');

  // Best counted play per player code: highest Points, then earliest Time.
  var best = {};
  scores.forEach(function (s) {
    if (s['Status'] !== 'Counted' || !GAMES[s['Game']]) return;
    var pts = Number(s['Points']), t = new Date(s['Time']).getTime();
    var b = best[s['Code']];
    if (!b || pts > b.pts || (pts === b.pts && t < b.t)) best[s['Code']] = { game: s['Game'], pts: pts, t: t };
  });

  // Keep what was already sent (and any "No" typed by hand) across rebuilds.
  var sheet = book.getSheetByName(CONFIG.TAB) || book.insertSheet(CONFIG.TAB);
  var old = {};
  if (sheet.getLastRow() > 1) {
    var prev = sheet.getDataRange().getValues(), pc = index_(prev[0]);
    prev.slice(1).forEach(function (r) {
      old[r[pc['Code']]] = { send: r[pc['Send?']], wa: r[pc['WhatsApp']], em: r[pc['Email status']], note: r[pc['Note']] };
    });
  }

  var list = players.map(function (p) {
    var b = best[p['Code']], o = old[p['Code']] || {};
    var why = '';
    if (p['Status'] === 'Removed') why = 'Removed player';
    else if (CONFIG.STUDENTS_ONLY && String(p['Student or parent']).toLowerCase() !== 'student') why = 'Parent';
    else if (!b) why = 'No counted game';
    else if (CONFIG.REQUIRE_CONSENT && p['Consent'] !== 'Yes') why = 'No consent';
    var send = why ? 'No' : (String(o.send).toLowerCase() === 'no' ? 'No' : 'Yes');
    return { p: p, b: b, o: o, why: why, send: send, code: p['Code'],
      phone: String(p['Phone']).replace(/\D/g, '').slice(-10), email: String(p['Email']).trim().toLowerCase() };
  });

  // Duplicates: one WhatsApp per phone number, one email per address. Whoever already got it keeps it;
  // otherwise the copy with the best score (then the earliest) gets it and the others are marked Skipped.
  var waOwner = {}, emOwner = {};
  var live = list.filter(function (r) { return r.send === 'Yes'; });
  live.forEach(function (r) {
    if (r.phone && /^Sent/.test(r.o.wa) && !waOwner[r.phone]) waOwner[r.phone] = r.code;
    if (r.email && /^Sent/.test(r.o.em) && !emOwner[r.email]) emOwner[r.email] = r.code;
  });
  live.slice().sort(function (a, b) { return (b.b.pts - a.b.pts) || (a.b.t - b.b.t); }).forEach(function (r) {
    if (r.phone && !waOwner[r.phone]) waOwner[r.phone] = r.code;
    if (r.email && !emOwner[r.email]) emOwner[r.email] = r.code;
  });
  var status = function (prev, isYes, owner, me, what) {
    if (/^Sent/.test(prev)) return prev;
    if (isYes && owner && owner !== me) return 'Skipped: same ' + what + ' as ' + owner;
    return /^Skipped/.test(prev) ? '' : (prev || '');
  };

  var out = [], count = { yes: 0, no: 0, dup: 0 };
  list.forEach(function (r) {
    var yes = r.send === 'Yes';
    var wa = status(r.o.wa, yes, waOwner[r.phone], r.code, 'phone');
    var em = status(r.o.em, yes, emOwner[r.email], r.code, 'email');
    var note = r.why || (yes ? '' : 'Set to No by hand');
    if (yes && /^Skipped/.test(wa) && /^Skipped/.test(em)) { note = 'Duplicate of ' + waOwner[r.phone]; count.dup++; }
    else if (yes && (/^Skipped/.test(wa) || /^Skipped/.test(em))) note = 'Shares phone or email with another player';
    yes ? count.yes++ : count.no++;
    var b = r.b, p = r.p;
    out.push([r.code, p['Name'], firstName_(p['Name']), String(p['Phone']), p['Email'],
      b ? b.game : '', b ? b.pts : '', b ? new Date(b.t) : '', b ? GAMES[b.game].career : '',
      r.send, wa, em, note]);
  });

  sheet.clearContents();
  sheet.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  if (out.length) sheet.getRange(2, 1, out.length, COLS.length).setValues(out);
  sheet.getRange(2, 4, Math.max(out.length, 1), 1).setNumberFormat('@');   // keep phone as text
  sheet.setFrozenRows(1);
  return count;
}

// ---------- senders ----------

function sendWhatsApp_(phone, first, game) {
  var to = String(phone).replace(/\D/g, '');
  if (to.length === 10) to = '91' + to;
  if (!/^91[6-9]\d{9}$/.test(to)) return 'Failed: bad number ' + phone;
  var p = gupshup_();
  var payload = {
    channel: 'whatsapp',
    source: p.source,
    destination: to,
    'src.name': p.app,
    template: JSON.stringify({ id: GAMES[game].template, params: [first] })
  };
  if (CONFIG.WA_HEADER_IMAGE_URL) payload.message = JSON.stringify({ type: 'image', image: { link: CONFIG.WA_HEADER_IMAGE_URL } });
  try {
    var res = UrlFetchApp.fetch('https://api.gupshup.io/wa/api/v1/template/msg', {
      method: 'post', payload: payload, muteHttpExceptions: true,
      headers: { apikey: p.key }
    });
    var text = res.getContentText(), json = {};
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    if (json.status === 'submitted') return 'Sent ' + stamp_() + ' (' + json.messageId + ')';
    return 'Failed: HTTP ' + res.getResponseCode() + ' ' + text.slice(0, 200);
  } catch (e) {
    return 'Failed: ' + e.message;
  }
}

function sendEmail_(to, first, game) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to).trim())) return 'Failed: bad email ' + to;
  var g = GAMES[game];
  var paras = ['Hi ' + first + ','].concat([EMAIL_OPEN], g.body, EMAIL_CLOSE);
  var plain = paras.map(function (s) { return s.replace(/\*\*/g, ''); }).join('\n\n');
  var opts = { from: CONFIG.FROM, name: CONFIG.FROM_NAME, replyTo: CONFIG.FROM };
  if (CONFIG.EMAIL_BANNER_DRIVE_ID) opts.inlineImages = { banner: DriveApp.getFileById(CONFIG.EMAIL_BANNER_DRIVE_ID).getBlob() };
  opts.htmlBody = emailHtml_(first, game, CONFIG.EMAIL_BANNER_DRIVE_ID ? 'cid:banner' : '');
  try {
    GmailApp.sendEmail(String(to).trim(), g.subject.replace('{name}', first), plain, opts);
    return 'Sent ' + stamp_();
  } catch (e) {
    return 'Failed: ' + e.message;
  }
}

/** Gupshup settings, with stray spaces / line breaks from pasting removed. */
function gupshup_() {
  var p = PropertiesService.getScriptProperties();
  var get = function (k) { return String(p.getProperty(k) || '').replace(/\s+/g, ''); };
  return { key: get('GUPSHUP_API_KEY'), source: get('GUPSHUP_SOURCE').replace(/^\+/, ''), app: String(p.getProperty('GUPSHUP_APP_NAME') || '').trim() };
}

/** Shows what the script will send to Gupshup (key masked). Sends nothing. */
function so_checkGupshup() {
  var g = gupshup_();
  Logger.log('Key length ' + g.key.length + ', ends ...' + g.key.slice(-4) + '; source ' + g.source + '; app name "' + g.app + '"');
  if (!g.app) Logger.log('MISSING: Script property GUPSHUP_APP_NAME is empty. Gupshup refuses sends without it.');
  if (!/^91\d{10}$/.test(g.source)) Logger.log('CHECK: GUPSHUP_SOURCE should be 91 + 10 digits.');
}

/** The email as a branded card: banner, gold rule, text, career-match box, sign-off, navy footer. */
function emailHtml_(first, game, bannerSrc) {
  var g = GAMES[game];
  var NAVY = '#0b1f4b', GOLD = '#c8962e', TEXT = '#2b2b2b';
  var P = 'margin:0 0 16px;font-size:16px;line-height:1.6;color:' + TEXT + ';';
  var p = function (html, extra) { return '<p style="' + P + (extra || '') + '">' + html + '</p>'; };
  var intro = esc_(g.body[0]).replace(esc_(game), '<b style="color:' + NAVY + '">' + esc_(game) + '</b>');
  var career = g.body[1].replace(/\*\*/g, '').replace(/^Your career match:\s*/, '');
  var counsel = esc_(EMAIL_CLOSE[1]).replace('Just reply to this email.', '<b>Just reply to this email.</b>');
  return '' +
    '<div style="margin:0;padding:0;background:#f3efe6">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3efe6">' +
    '<tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e6dfcf;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">' +
    (bannerSrc ? '<tr><td style="padding:0;line-height:0"><img src="' + bannerSrc + '" width="600" alt="Sanjay Saraf Educational Institute" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>' : '') +
    '<tr><td style="height:4px;line-height:4px;font-size:0;background:' + GOLD + '">&nbsp;</td></tr>' +
    '<tr><td style="padding:32px 36px 8px">' +
      p('Hi ' + esc_(first) + ',', 'font-size:18px;font-weight:bold;color:' + NAVY + ';') +
      p(esc_(EMAIL_OPEN)) +
      p(intro) +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px;background:#f7f3ea;border-left:4px solid ' + GOLD + ';border-radius:8px">' +
      '<tr><td style="padding:18px 20px">' +
        '<div style="font-size:12px;letter-spacing:1.5px;font-weight:bold;color:#a87b1f;text-transform:uppercase;margin:0 0 6px">Your career match</div>' +
        '<div style="font-size:22px;line-height:1.3;font-weight:bold;color:' + NAVY + '">' + esc_(career) + '</div>' +
      '</td></tr></table>' +
      p(esc_(g.body[2])) +
      '<div style="height:1px;background:#ece6d8;margin:8px 0 22px"></div>' +
      p(esc_(EMAIL_CLOSE[0])) +
      p(counsel) +
      p(esc_(EMAIL_CLOSE[2]), 'font-weight:bold;color:' + NAVY + ';') +
      '<p style="margin:24px 0 24px;font-size:16px;line-height:1.4;color:' + TEXT + '">Warm regards,<br><b style="color:' + NAVY + '">Team SSEI</b><br>' +
      '<span style="font-size:13px;color:#777">Sanjay Saraf Educational Institute</span></p>' +
    '</td></tr>' +
    '<tr><td align="center" style="background:' + NAVY + ';padding:18px 24px;font-size:12px;line-height:1.6;color:#d9def0">' +
      '<b style="color:#ffffff">Sanjay Saraf Educational Institute</b><br>Catalysing Careers, Transforming Lives<br>' +
      '<span style="color:' + GOLD + '">Have a question about your career? Just reply to this email.</span>' +
    '</td></tr>' +
    '</table></td></tr></table></div>';
}

// ---------- helpers ----------

function setupProblems_() {
  var out = [], p = PropertiesService.getScriptProperties();
  if (CONFIG.SEND_WHATSAPP) ['GUPSHUP_API_KEY', 'GUPSHUP_SOURCE', 'GUPSHUP_APP_NAME'].forEach(function (k) {
    if (!p.getProperty(k)) out.push('Script property ' + k + ' is missing');
  });
  if (CONFIG.SEND_EMAIL && GmailApp.getAliases().indexOf(CONFIG.FROM) < 0 && Session.getActiveUser().getEmail() !== CONFIG.FROM) {
    out.push(CONFIG.FROM + ' is not a Send-mail-as alias of ' + Session.getActiveUser().getEmail());
  }
  ['Players', 'Scores'].forEach(function (t) { if (!SpreadsheetApp.getActive().getSheetByName(t)) out.push('No "' + t + '" tab'); });
  return out;
}

function rows_(book, name) {
  var sheet = book.getSheetByName(name);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var v = sheet.getDataRange().getValues(), h = v[0].map(function (x) { return String(x).trim(); });
  return v.slice(1).map(function (r) { var o = {}; h.forEach(function (k, i) { o[k] = r[i]; }); return o; });
}

function index_(header) { var c = {}; header.forEach(function (h, i) { c[String(h).trim()] = i; }); return c; }

function firstName_(name) {
  var w = String(name).trim().split(/\s+/)[0] || 'there';
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
}

function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function stamp_() { return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd MMM HH:mm'); }
