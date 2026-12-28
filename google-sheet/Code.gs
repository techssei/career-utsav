/**
 * Copies Career Utsav players and scores, and the Umang sign-ups, from the site into this sheet, once a minute.
 * One way only: nothing typed here goes back to the site.
 *
 * Set up: Extensions > Apps Script, paste this file, save, reload the sheet, then use the
 * "Career Utsav" menu > Connect to the site.
 *
 * Add your own columns anywhere on these tabs; they are never touched. Sorting and filtering
 * are fine. Don't rename the headings below or edit the ID column: rows are matched by ID.
 */
var TABS = {
  Players: {
    key: 'players',
    columns: ['Code', 'Name', 'Phone', 'Email', 'Student or parent', 'Stream', 'Consent', 'Signed up at', 'Status',
      'Games played', 'Average', 'Rank', 'Score: Brands', 'Score: Crisis', 'Score: Price Tags', 'Score: Too Good',
      'Score: Emojis', 'Score: Rocket', 'Gift collected', 'Registered', 'Last played', 'Results page', 'ID']
  },
  Scores: {
    key: 'scores',
    columns: ['Time', 'Code', 'Name', 'Game', 'Where', 'Result', 'Opponent code', 'Seconds', 'Score', 'Out of', 'Points',
      'Entered by', 'Status', 'ID']
  },
  Umang: {
    key: 'umang',
    columns: ['Name', 'Phone', 'Email', 'Future plans', 'Status', 'Phone checked by OTP', 'Signed up', 'Joined', 'Band given',
      'Given by', 'ID']
  }
};
var DATES = ['Registered', 'Last played', 'Time', 'Signed up', 'Joined', 'Band given'];
var NUMBERS = ['Games played', 'Average', 'Rank', 'Score', 'Out of', 'Points', 'Seconds', 'Score: Brands', 'Score: Crisis',
  'Score: Price Tags', 'Score: Too Good', 'Score: Emojis', 'Score: Rocket'];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Career Utsav')
    .addItem('Update now', 'updateNow')
    .addItem('Connect to the site', 'connect')
    .addItem('Stop updating', 'disconnect')
    .addToUi();
}

function connect() {
  var ui = SpreadsheetApp.getUi();
  var site = ui.prompt('Site address', 'For example https://career-utsav.netlify.app', ui.ButtonSet.OK_CANCEL);
  if (site.getSelectedButton() !== ui.Button.OK) return;
  var key = ui.prompt('Sheet key', 'The SHEET_KEY value from the site\'s settings', ui.ButtonSet.OK_CANCEL);
  if (key.getSelectedButton() !== ui.Button.OK) return;
  var address = site.getResponseText().trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^\/]+$/.test(address)) return ui.alert('The address must start with https:// and have nothing after the site name.');
  PropertiesService.getScriptProperties().setProperty('SITE', address);
  // The key goes in the connecting person's own properties: other editors of the sheet can't read it.
  // The every-minute trigger runs as that person, so it can.
  PropertiesService.getUserProperties().setProperty('KEY', key.getResponseText().trim());
  PropertiesService.getScriptProperties().deleteProperty('KEY');
  SpreadsheetApp.getActive().setSpreadsheetTimeZone('Asia/Kolkata');
  sync(); // stops here with a message if the address or key is wrong
  removeTriggers();
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(1).create();
  ui.alert('Connected. The Players, Scores and Umang tabs now update every minute.');
}

function disconnect() {
  removeTriggers();
  PropertiesService.getUserProperties().deleteProperty('KEY');
  PropertiesService.getScriptProperties().deleteProperty('KEY');
  SpreadsheetApp.getActive().toast('Updates stopped. The rows already here stay.', 'Career Utsav');
}

function updateNow() {
  sync();
  SpreadsheetApp.getActive().toast('Up to date.', 'Career Utsav');
}

/** The sheet key. Older versions kept it where every editor could read it: move it once. */
function siteKey() {
  var user = PropertiesService.getUserProperties();
  var script = PropertiesService.getScriptProperties();
  var old = script.getProperty('KEY');
  if (old) {
    if (!user.getProperty('KEY')) user.setProperty('KEY', old);
    script.deleteProperty('KEY');
  }
  return user.getProperty('KEY');
}

function removeTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t);
  });
}

function sync() {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) return; // another update is running
  try {
    var props = PropertiesService.getScriptProperties();
    if (!props.getProperty('SITE')) throw new Error('Not connected yet. Use Career Utsav > Connect to the site.');
    var res = UrlFetchApp.fetch(props.getProperty('SITE') + '/api/sheet', {
      headers: { Authorization: 'Bearer ' + siteKey() }, muteHttpExceptions: true, followRedirects: false
    });
    var status = res.getResponseCode();
    if (status === 401 || status === 404) throw new Error('The site did not accept the sheet key. Check SHEET_KEY, then connect again.');
    if (status !== 200) throw new Error('The site answered with error ' + status + '. The sheet will try again in a minute.');
    var data = JSON.parse(res.getContentText());
    data.players.forEach(function (p) { p['Results page'] = props.getProperty('SITE') + '/p/' + p.ID; });
    var book = SpreadsheetApp.getActive();
    Object.keys(TABS).forEach(function (name) {
      var records = data[TABS[name].key];
      if (records) writeTab(book, name, TABS[name].columns, records); // an older site doesn't send every tab
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function writeTab(book, name, columns, records) {
  var sheet = book.getSheetByName(name) || book.insertSheet(name);
  var at = headings(sheet, columns);
  var width = sheet.getLastColumn();
  var height = Math.max(sheet.getLastRow() - 1, 0);
  var grid = height ? sheet.getRange(2, 1, height, width).getValues() : [];

  // Last row with an ID, not the last row with anything: your own columns may be filled
  // further down (checkboxes, formulas) and new people should still follow straight on.
  var rowOf = {};
  var end = 0;
  grid.forEach(function (cells, i) {
    var id = String(cells[at.ID]);
    if (id) { rowOf[id] = i; end = i + 1; }
  });

  var changed = [];
  var added = [];
  records.forEach(function (r) {
    var values = columns.map(function (c) { return toCell(c, r[c]); });
    var i = rowOf[r.ID];
    if (i === undefined) added.push({ row: end + added.length, values: values });
    else if (columns.some(function (c, n) { return !same(grid[i][at[c]], values[n]); })) changed.push({ row: i, values: values });
  });

  var needed = end + added.length + 1 - sheet.getMaxRows();
  if (needed > 0) sheet.insertRowsAfter(sheet.getMaxRows(), needed);
  if (added.length) {
    columns.forEach(function (c) {
      sheet.getRange(added[0].row + 2, at[c] + 1, added.length, 1)
        .setNumberFormat(DATES.indexOf(c) >= 0 ? 'd mmm, h:mm am/pm' : NUMBERS.indexOf(c) >= 0 ? '0.##' : '@');
    });
  }
  runs(changed, function (r) { return r.row; }).concat(added.length ? [added] : []).forEach(function (rows) {
    // Only our own columns, in side-by-side blocks, so anything between them is left alone.
    runs(columns.map(function (c, n) { return { col: at[c], n: n }; }).sort(function (a, b) { return a.col - b.col; }),
      function (c) { return c.col; }).forEach(function (block) {
      sheet.getRange(rows[0].row + 2, block[0].col + 1, rows.length, block.length)
        .setValues(rows.map(function (r) { return block.map(function (c) { return r.values[c.n]; }); }));
    });
  });
}

/** Where each of our columns is, adding any that are missing. */
function headings(sheet, columns) {
  var width = sheet.getLastColumn();
  var names = width ? sheet.getRange(1, 1, 1, width).getValues()[0].map(function (x) { return String(x).trim(); }) : [];
  var missing = columns.filter(function (c) { return names.indexOf(c) < 0; });
  if (missing.length) {
    var short = names.length + missing.length - sheet.getMaxColumns();
    if (short > 0) sheet.insertColumnsAfter(sheet.getMaxColumns(), short);
    sheet.getRange(1, names.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    names = names.concat(missing);
  }
  var at = {};
  columns.forEach(function (c) { at[c] = names.indexOf(c); });
  return at;
}

/** Splits a sorted list wherever the numbers stop being consecutive. */
function runs(list, number) {
  return list.sort(function (a, b) { return number(a) - number(b); }).reduce(function (out, item) {
    var last = out[out.length - 1];
    if (last && number(last[last.length - 1]) + 1 === number(item)) last.push(item);
    else out.push([item]);
    return out;
  }, []);
}

function toCell(column, x) {
  if (x === null || x === undefined) return '';
  if (DATES.indexOf(column) >= 0) return new Date(x);
  // A leading quote stops a name like "=1+1" from running as a formula.
  return typeof x === 'string' && /^[=+\-@]/.test(x) ? "'" + x : x;
}

function same(a, b) {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && Math.abs(a.getTime() - b.getTime()) < 1000;
  }
  return String(a).replace(/^'/, '') === String(b).replace(/^'/, '');
}
