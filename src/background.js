// Background worker. When you click the extension's icon or press its
// shortcut on a Colonist tab, it takes a screenshot of the tab and hands it to
// the page, where src/boardreader.js reads the board off it.
//
// Chrome only lets an extension capture a tab right after you click its icon
// or press its shortcut on that tab (the "activeTab" permission), which is why
// it can't happen on its own when the game starts.
'use strict';

var BEFORE = 'colonist-assist:before-capture';
var CAPTURED = 'colonist-assist:captured';
var TITLE = 'Colonist 1v1 Assist: read the board off the screen';

// a mark on the icon, so a click never seems to do nothing
function mark(tabId, text, title) {
  try {
    chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: text === '!' ? '#d93025' : '#5f6368' });
    chrome.action.setBadgeText({ tabId: tabId, text: text });
    chrome.action.setTitle({ tabId: tabId, title: title || TITLE });
  } catch (err) {
    // tab went away
  }
}

async function readBoard(tab) {
  if (!tab || tab.id == null) return;
  mark(tab.id, '…');
  try {
    // only the Colonist page has the extension's script in it, so if this
    // goes unanswered it's another site, or a Colonist tab opened before the
    // extension was (re)loaded. The page also tucks the panel away first, in
    // case it's over the board, and answers once it's off the screen
    await chrome.tabs.sendMessage(tab.id, { type: BEFORE });
  } catch (err) {
    console.warn('[Colonist 1v1 Assist] page did not answer:', err && err.message);
    mark(tab.id, '!', 'Colonist 1v1 Assist: open a Colonist game. If you are in one, reload the tab and try again.');
    return;
  }
  var reply = { type: CAPTURED };
  try {
    reply.dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } catch (err) {
    reply.error = String((err && err.message) || err);
    console.warn('[Colonist 1v1 Assist] screenshot failed:', reply.error);
  }
  try {
    await chrome.tabs.sendMessage(tab.id, reply);
    mark(tab.id, reply.error ? '!' : '', reply.error ? 'Colonist 1v1 Assist: ' + reply.error : TITLE);
  } catch (err) {
    console.warn('[Colonist 1v1 Assist] could not hand the screenshot over:', err && err.message);
    mark(tab.id, '!', 'Colonist 1v1 Assist: reload the Colonist tab and try again.');
  }
}

chrome.action.onClicked.addListener(readBoard);

chrome.commands.onCommand.addListener(function (command, tab) {
  if (command === 'read-board') readBoard(tab);
});

// the panel asks which key to mention (and so finds out this worker is up)
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== 'colonist-assist:shortcut') return false;
  chrome.commands.getAll().then(function (all) {
    var mine = all.filter(function (c) { return c.name === 'read-board'; })[0];
    sendResponse({ shortcut: (mine && mine.shortcut) || '' });
  }, function () {
    sendResponse({ shortcut: '' });
  });
  return true;
});
