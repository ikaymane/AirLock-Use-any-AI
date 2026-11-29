// Service worker. Tiny on purpose: it never sees a real value and makes no network request.
//  - toolbar button: show / hide the panel in the current chat tab;
//  - tells our panel iframe which tab it is in, so it can open a port to that tab's content script.

const panelUrl = chrome.runtime.getURL('panel.html');
const fromPanel = (s: chrome.runtime.MessageSender) => s.id === chrome.runtime.id && typeof s.url === 'string' && (s.url === panelUrl || s.url.startsWith(panelUrl + '?'));

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) chrome.tabs.sendMessage(tab.id, { t: 'toggle' }).catch(() => chrome.runtime.openOptionsPage());
});

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if ((m as { t?: string })?.t === 'whoami' && fromPanel(sender) && sender.tab?.id !== undefined) {
    reply({ tabId: sender.tab.id });
    return;
  }
  if ((m as { t?: string })?.t === 'options' && fromPanel(sender)) void chrome.runtime.openOptionsPage();
});
