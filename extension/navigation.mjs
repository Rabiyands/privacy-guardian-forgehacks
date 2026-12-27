// A single native link list for all full-page tools. No access to draft or pairing data.
const groups = [
  [
    'Protection',
    [
      [
        'preferences',
        'Settings',
        'M4 7h5m4 0h7M4 17h9m4 0h3M9 4v6m8 4v6M9 7a2 2 0 1 1 4 0 2 2 0 1 1-4 0m4 10a2 2 0 1 1 4 0 2 2 0 1 1-4 0'
      ],
      [
        'preferences#sensitive',
        'What gets checked',
        'M9 5h11M9 12h11M9 19h11M2 5l1.5 1.5L6 3.5M2 12l1.5 1.5L6 10.5M2 19l1.5 1.5L6 17.5'
      ],
      ['onboarding', 'Setup', 'M12 2 3.5 5v6q0 7 8.5 11 8.5-4 8.5-11V5zM8 11l3 3 5-5']
    ]
  ],
  [
    'Tools',
    [
      [
        'composer',
        'Private Composer',
        'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M9 15l1-4 9-9 3 3-9 9z'
      ],
      ['inspect', 'Inspect file', 'M11 21H5V3h9l5 5v3M14 3v6h5M18 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0m-1 3 4 3'],
      [
        'share',
        'Share securely',
        'M8 11l8-5M8 13l8 5M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0m0 14a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
      ],
      ['rules', 'Protection rules', 'M3 4h6v6H3zM15 14h6v6h-6zM6 10v5q0 2 2 2h7m0-10 2 2 4-5'],
      ['rules#test', 'Test rules', 'M9 3h6m-5 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8']
    ]
  ],
  [
    'Review history',
    [
      ['activity', 'Activity', 'M3 12a9 9 0 1 0 2-6L3 8m0-5v5h5m4-1v5l3 2'],
      ['reports', 'Reports', 'M3 3v18h18M8 16v-5m5 5V5m5 11V9']
    ]
  ],
  [
    'Support',
    [['help', 'Help & demos', 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3v.1']]
  ]
];

export function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('symbol');
  const line = document.createElementNS(svg.namespaceURI, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}

const sidebar = document.querySelector('.sidebar');
const main = document.querySelector('main');
main.tabIndex = -1;
main.id ||= 'main';
const skip = document.createElement('a');
skip.className = 'skip';
skip.href = '#' + main.id;
skip.textContent = 'Skip to content';
// Keep the current tool hash and the exact extension URL checked by the worker.
skip.onclick = (event) => {
  event.preventDefault();
  menu(false);
  main.focus();
  main.scrollIntoView();
};
document.body.prepend(skip);
const brand = document.createElement('a');
brand.className = 'brand';
brand.href = 'popup.html';
const mark = new Image(22, 22);
mark.alt = '';
mark.src = 'icons/brand-mark.svg';
brand.append(mark, 'Privacy Guardian');
const toggle = document.createElement('button');
toggle.type = 'button';
toggle.append(icon('M3 6h18M3 12h18M3 18h18'), 'Menu');
toggle.setAttribute('aria-controls', 'workspace-links');
const nav = document.createElement('nav');
nav.id = 'workspace-links';
nav.setAttribute('aria-label', 'Extension pages');
sidebar.append(brand, toggle, nav);
const page = location.pathname.slice(1, -5);
const links = new Map();
for (const [name, entries] of groups) {
  const title = document.createElement('h2');
  title.textContent = name;
  nav.append(title);
  for (const [key, label, path] of entries) {
    const [target, hash] = key.split('#');
    const link = document.createElement('a');
    link.href = target + '.html' + (hash ? '#' + hash : '');
    link.append(icon(path), label);
    // Retain sensitive input in its original tab, without persisting it.
    if (target !== page && (['composer', 'inspect', 'share', 'rules'].includes(page) || target === 'share')) {
      link.target = '_blank';
      link.rel = 'noopener';
    }
    if (target === page) {
      if (page === 'rules' && !hash) link.href = '#manager';
      link.addEventListener('click', (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        menu(false);
        if (hash && location.hash === '#' + hash) {
          event.preventDefault();
          const target = document.getElementById(hash) || document.querySelector('#testing h1');
          target.tabIndex = -1;
          target.focus({ preventScroll: true });
          target.scrollIntoView();
        } else if (!hash && page !== 'rules') {
          event.preventDefault();
          if (location.hash) history.pushState(null, '', location.pathname);
          markCurrent();
          main.focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }
      });
    }
    nav.append(link);
    links.set(key, link);
  }
}
function markCurrent() {
  const key = links.has(page + location.hash) ? page + location.hash : page;
  for (const [id, link] of links) {
    if (id === key) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
const compact = matchMedia('(max-width: 860px)');
function menu(open) {
  nav.hidden = compact.matches && !open;
  toggle.hidden = !compact.matches;
  toggle.setAttribute('aria-expanded', String(!nav.hidden));
}
toggle.onclick = () => menu(nav.hidden);
sidebar.addEventListener('click', (event) => {
  if (compact.matches && event.target.closest('a[target="_blank"]')) {
    menu(false);
    toggle.focus();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && compact.matches && !nav.hidden) {
    menu(false);
    toggle.focus();
  }
});
sidebar.addEventListener('focusout', (e) => {
  if (e.relatedTarget && !sidebar.contains(e.relatedTarget)) menu(false);
});
document.addEventListener('click', (e) => {
  if (!sidebar.contains(e.target)) menu(false);
});
compact.addEventListener('change', () => menu(false));
window.addEventListener('hashchange', markCurrent);
if (page === 'help') {
  const reveal = () => {
    const topic = document.getElementById(location.hash.slice(1));
    if (!topic?.matches('details.help-section')) return;
    topic.open = true;
    topic.querySelector('summary').focus({ preventScroll: true });
    topic.scrollIntoView();
  };
  window.addEventListener('hashchange', reveal);
  reveal();
}
menu(false);
markCurrent();

// Keep both rule views and every full-page tool in sync with the popup and page review.
for (const title of main.querySelectorAll('.intro > h1')) {
  const row = document.createElement('div');
  row.className = 'page-title';
  title.before(row);
  const modes = document.createElement('div');
  modes.className = 'appearance';
  modes.setAttribute('role','group');
  modes.setAttribute('aria-label','Appearance');
  const dark = document.documentElement.hasAttribute('data-pg-dark');
  for (const [mode, label, path] of [
    ['light','Light','M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0'],
    ['dark','Dark','M21 14A9.3 9.3 0 0 1 10 3a9.4 9.4 0 1 0 11 11Z']
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.appearance = mode;
    button.setAttribute('aria-pressed',String(dark === (mode === 'dark')));
    button.append(icon(path),label);
    modes.append(button);
  }
  row.append(title,modes);
}
