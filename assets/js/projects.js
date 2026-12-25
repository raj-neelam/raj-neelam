(() => {
'use strict';
const list = document.querySelector('#list'), bar = document.querySelector('#filters');
const kinds = () => ['All', ...new Set([...list.children].map(c => c.dataset.kind))];
let now = 'All';
const apply = () => {
  [...list.children].forEach(c => { c.hidden = now !== 'All' && c.dataset.kind !== now; });
  [...bar.children].forEach(b => b.setAttribute('aria-pressed', String(b.textContent === now)));
};
const buttons = () => {
  bar.replaceChildren(...kinds().map(k => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = k; b.addEventListener('click', () => { now = k; apply(); }); return b; }));
  apply();
};
buttons();
/* New public repositories appear here by themselves. Forks and the profile repository are left out. */
fetch('https://api.github.com/users/raj-neelam/repos?per_page=100&sort=created').then(r => r.ok ? r.json() : []).then(repos => {
  const have = new Set([...list.children].map(c => c.dataset.repo.toLowerCase())); let added = false;
  repos.filter(r => !r.fork && r.name !== 'raj-neelam' && !have.has(r.name.toLowerCase())).forEach(r => {
    const li = document.createElement('li'), h = document.createElement('h2'), p = document.createElement('p'), l = document.createElement('p'), a = document.createElement('a');
    li.dataset.kind = 'New'; li.dataset.repo = r.name; h.textContent = r.name.replace(/[-_]/g, ' '); p.textContent = r.description || '';
    l.className = 'links'; a.className = 'btn small'; a.href = 'https://github.com/raj-neelam/' + encodeURIComponent(r.name); a.textContent = 'Code'; l.append(a);
    li.append(h, p, l); list.prepend(li); added = true;
  });
  if (added) buttons();
}).catch(() => { /* offline: the built-in list is enough */ });
})();
