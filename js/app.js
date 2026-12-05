// Starts everything on the first click and switches between the pages
// (home = the lily, letter, and later the photo album) without reloading,
// so the music never stops.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const intro = $('intro');
  const home = $('view-home');
  const hint = $('hint');
  const toLetter = $('to-letter');
  const letterView = $('view-letter');
  const letterBody = $('letter-body');
  const views = [...document.querySelectorAll('.view')];

  // ---------- the letter ----------
  const L = window.LETTER || {};
  const lines = [];
  const add = (tag, cls, text) => {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    lines.push(el);
  };
  if (L.greeting) add('p', 'greeting', L.greeting);
  (L.paragraphs || []).forEach((p) => add('p', 'para', p));
  if (L.signoff) add('p', 'signoff', L.signoff);
  if (L.name) add('p', 'signature', L.name);
  lines.forEach((el, i) => { el.style.setProperty('--i', i); letterBody.appendChild(el); });

  // ---------- start ----------
  let started = false;
  $('begin').addEventListener('click', () => {
    started = true;
    intro.classList.add('gone');
    setTimeout(() => intro.remove(), 1200);
    window.Field.start();
    window.Player.start();
    showView();
  }, { once: true });

  window.addEventListener('field:bloomed', () => {
    home.classList.add('shown');
    // the letter button arrives after the title, and then stays
    setTimeout(() => {
      toLetter.classList.add('shown');
      toLetter.tabIndex = 0;
    }, 1400);
  });

  // the hint fades once she has played with the flower
  window.addEventListener('field:interact', () => setTimeout(() => hint.classList.add('gone'), 2500));

  // ---------- page switching ----------
  let pauseTimer = null;
  function showView() {
    const wanted = location.hash.slice(1) || 'home';
    const target = views.find((v) => v.dataset.view === wanted) || home;
    const name = target.dataset.view;
    document.body.dataset.view = name;
    views.forEach((v) => {
      const on = v === target;
      v.classList.toggle('active', on);
      v.inert = !on;
    });

    clearTimeout(pauseTimer);
    if (name === 'home') {
      window.Field.resume();
    } else if (started) {
      // the lily dims behind the page; once the fade is done it stops drawing
      pauseTimer = setTimeout(() => window.Field.pause(), 1300);
    }

    if (name === 'letter') {
      letterView.scrollTop = 0;
      // replay the paragraph fade each time she opens it
      letterView.classList.remove('reveal');
      void letterView.offsetWidth;
      letterView.classList.add('reveal');
      letterView.focus({ preventScroll: true });
    }
  }
  window.addEventListener('hashchange', showView);
  showView();
})();
