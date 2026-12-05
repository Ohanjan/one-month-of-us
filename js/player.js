// Small ASCII music player. Plays window.SONGS on repeat.
(() => {
  'use strict';

  const songs = (window.SONGS || []).filter((s) => s && s.file);
  const audio = new Audio();
  audio.preload = 'auto';
  const VOLUME = 0.8;

  const $ = (id) => document.getElementById(id);
  const el = {
    root: $('player'), title: $('np-title'), bar: $('np-bar'),
    prev: $('prev'), play: $('play'), next: $('next'),
    repeat: $('repeat'), listToggle: $('list-toggle'), list: $('playlist'),
  };

  let index = 0;
  let mode = 'all'; // 'all' = whole list on repeat, 'one' = current song on repeat
  let failures = 0;
  let fadeTimer = null;

  const fmt = (s) => {
    if (!isFinite(s)) return '--:--';
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  };
  const label = (s) => (s.artist ? `${s.title} — ${s.artist}` : s.title);

  function load(i) {
    if (!songs.length) return;
    index = (i + songs.length) % songs.length;
    audio.src = songs[index].file;
    audio.loop = mode === 'one';
    render();
    // some songs change the look of the page (see "mood" in songs.js)
    const mood = songs[index].mood || 'red';
    if (document.body.dataset.mood !== mood) {
      document.body.dataset.mood = mood;
      window.dispatchEvent(new CustomEvent('mood', { detail: mood }));
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: songs[index].title, artist: songs[index].artist || '', album: 'one month of us',
      });
    }
  }

  function play() {
    if (!songs.length) return;
    if (!audio.src) load(index);
    audio.play().catch(() => {});
  }

  // first play eases the volume in instead of starting loud
  function playWithFadeIn() {
    if (!songs.length) return;
    audio.volume = 0;
    play();
    clearInterval(fadeTimer);
    fadeTimer = setInterval(() => {
      audio.volume = Math.min(VOLUME, audio.volume + 0.02);
      if (audio.volume >= VOLUME) clearInterval(fadeTimer);
    }, 60);
  }

  const toggle = () => (audio.paused ? play() : audio.pause());
  const go = (step) => { load(index + step); play(); };

  function renderBar() {
    const width = window.innerWidth < 500 ? 16 : 24;
    const frac = audio.duration ? audio.currentTime / audio.duration : 0;
    const filled = Math.round(frac * width);
    el.bar.textContent = `${fmt(audio.currentTime)} [${'='.repeat(filled)}${'·'.repeat(width - filled)}] ${fmt(audio.duration)}`;
  }

  function render() {
    if (!songs.length) {
      el.title.textContent = 'no songs yet';
      el.bar.textContent = '';
      return;
    }
    el.title.textContent = label(songs[index]);
    el.play.textContent = audio.paused ? '>' : '||';
    el.play.setAttribute('aria-label', audio.paused ? 'play' : 'pause');
    el.repeat.textContent = `repeat: ${mode}`;
    [...el.list.children].forEach((li, i) => li.classList.toggle('current', i === index));
    renderBar();
  }

  function buildList() {
    el.list.innerHTML = '';
    songs.forEach((s, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.textContent = label(s);
      b.addEventListener('click', () => { load(i); play(); });
      li.appendChild(b);
      el.list.appendChild(li);
    });
  }

  // events
  audio.addEventListener('ended', () => { load(index + 1); play(); });
  audio.addEventListener('play', () => { failures = 0; render(); });
  audio.addEventListener('pause', render);
  audio.addEventListener('timeupdate', renderBar);
  audio.addEventListener('loadedmetadata', renderBar);
  audio.addEventListener('error', () => {
    failures++;
    if (failures < songs.length) { load(index + 1); play(); }
    else el.title.textContent = "couldn't load the songs";
  });

  el.play.addEventListener('click', toggle);
  el.prev.addEventListener('click', () => {
    if (audio.currentTime > 3) audio.currentTime = 0;
    else go(-1);
  });
  el.next.addEventListener('click', () => go(1));
  el.repeat.addEventListener('click', () => {
    mode = mode === 'all' ? 'one' : 'all';
    audio.loop = mode === 'one';
    render();
  });
  el.listToggle.addEventListener('click', () => {
    el.list.hidden = !el.list.hidden;
    el.listToggle.setAttribute('aria-expanded', String(!el.list.hidden));
  });
  el.bar.addEventListener('click', (e) => {
    if (!audio.duration) return;
    const r = el.bar.getBoundingClientRect();
    audio.currentTime = clamp((e.clientX - r.left) / r.width) * audio.duration;
  });
  const clamp = (x) => Math.max(0, Math.min(1, x));

  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', play);
    navigator.mediaSession.setActionHandler('pause', () => audio.pause());
    navigator.mediaSession.setActionHandler('previoustrack', () => go(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => go(1));
  }

  buildList();
  if (songs.length) load(0);
  render();

  window.Player = {
    start() {
      el.root.hidden = false;
      playWithFadeIn();
    },
  };
})();
