(() => {
  const html = document.documentElement;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mobileMQ = window.matchMedia('(max-width: 959px)');

  const spreads = Array.from(document.querySelectorAll('.spread'));
  const pages = Array.from(document.querySelectorAll('.page'));
  const viewport = document.getElementById('spreadsViewport');
  const flipOverlay = document.getElementById('flipOverlay');
  const flipLeaf = document.getElementById('flipLeaf');
  const flipFront = document.getElementById('flipFront');
  const flipBack = document.getElementById('flipBack');

  const prevArrow = document.getElementById('prevArrow');
  const nextArrow = document.getElementById('nextArrow');
  const cornerPrev = document.getElementById('cornerPrev');
  const cornerNext = document.getElementById('cornerNext');
  const edgeLeft = document.getElementById('edgeLeft');
  const edgeRight = document.getElementById('edgeRight');
  const spreadReadout = document.getElementById('spreadReadout');
  const chapDots = Array.from(document.querySelectorAll('.chap-dot'));
  const mobileDotsWrap = document.getElementById('mobileDots');
  const toastEl = document.getElementById('toast');

  let currentSpread = 0;
  let currentMobilePage = 0;
  let isFlipping = false;
  let soundEnabled = true;
  let audioCtx = null;
  let toastTimer = null;

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2500);
  }

  // ── SUBTLE SYNTHESIZED PAPER-TURN SOUND ──
  function playPageSound() {
    if (!soundEnabled || reducedMotion) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const dur = 0.13;
      const sampleRate = audioCtx.sampleRate;
      const buffer = audioCtx.createBuffer(1, sampleRate * dur, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.sin((i / data.length) * Math.PI) * 0.2;
      }

      const noise = audioCtx.createBufferSource();
      noise.buffer = buffer;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1050, audioCtx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(2200, audioCtx.currentTime + dur);
      filter.Q.value = 1.4;

      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.24, audioCtx.currentTime + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      noise.start();
    } catch {
      // Ignore browser autoplay restrictions
    }
  }

  const soundToggle = document.getElementById('soundToggle');
  soundToggle?.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundToggle.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
  });

  // ── PAPER / MIDNIGHT THEME TOGGLE ──
  const themeToggle = document.getElementById('themeToggle');
  function applyTheme(theme) {
    html.setAttribute('data-theme', theme);
    localStorage.setItem('folio-theme', theme);
    themeToggle.textContent = theme === 'midnight' ? 'Paper' : 'Midnight';
  }
  applyTheme(localStorage.getItem('folio-theme') || 'paper');
  themeToggle.addEventListener('click', () => {
    applyTheme(html.getAttribute('data-theme') === 'paper' ? 'midnight' : 'paper');
  });

  // ── MOBILE DOTS ──
  pages.forEach((_, idx) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'm-dot' + (idx === 0 ? ' active' : '');
    dot.setAttribute('aria-label', `Page ${idx + 1}`);
    dot.addEventListener('click', () => goToMobilePage(idx));
    mobileDotsWrap.appendChild(dot);
  });
  const mobileDots = Array.from(mobileDotsWrap.querySelectorAll('.m-dot'));

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function updateUI() {
    if (mobileMQ.matches) {
      spreadReadout.textContent = `${pad2(currentMobilePage + 1)} / ${pages.length}`;
      mobileDots.forEach((d, i) => d.classList.toggle('active', i === currentMobilePage));
      return;
    }

    const leftP = currentSpread * 2 + 1;
    const rightP = leftP + 1;
    spreadReadout.textContent = `${pad2(leftP)}–${pad2(rightP)} / ${pages.length}`;

    prevArrow.disabled = currentSpread === 0;
    nextArrow.disabled = currentSpread === spreads.length - 1;
    cornerPrev.disabled = currentSpread === 0;
    cornerNext.disabled = currentSpread === spreads.length - 1;

    chapDots.forEach((d, i) => d.classList.toggle('active', i === currentSpread));

    const ratio = currentSpread / (spreads.length - 1);
    edgeLeft.style.width = `${4 + Math.round(ratio * 7)}px`;
    edgeRight.style.width = `${4 + Math.round((1 - ratio) * 7)}px`;
  }

  // ── REAL-CONTENT 3D HORIZONTAL PAGE FLIP ──
  function clonePageInto(pageEl, targetEl) {
    targetEl.innerHTML = '';
    if (!pageEl) return;
    const clone = pageEl.cloneNode(true);
    clone.removeAttribute('id');
    clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    targetEl.appendChild(clone);
  }

  function goToSpread(targetIndex) {
    if (mobileMQ.matches) {
      goToMobilePage(targetIndex * 2);
      return;
    }

    const nextIdx = Math.max(0, Math.min(spreads.length - 1, targetIndex));
    if (nextIdx === currentSpread || isFlipping) return;

    const dir = nextIdx > currentSpread ? 'next' : 'prev';
    playPageSound();

    if (reducedMotion) {
      spreads[currentSpread].classList.remove('active');
      spreads[nextIdx].classList.add('active');
      currentSpread = nextIdx;
      updateUI();
      return;
    }

    const curRight = spreads[currentSpread].querySelector('.page-right');
    const curLeft = spreads[currentSpread].querySelector('.page-left');
    const nextLeft = spreads[nextIdx].querySelector('.page-left');
    const nextRight = spreads[nextIdx].querySelector('.page-right');

    if (dir === 'next') {
      clonePageInto(curRight, flipFront);
      clonePageInto(nextLeft, flipBack);
    } else {
      clonePageInto(curLeft, flipFront);
      clonePageInto(nextRight, flipBack);
    }

    isFlipping = true;
    flipLeaf.className = `flip-leaf dir-${dir}`;
    flipOverlay.classList.add('flipping');

    setTimeout(() => {
      spreads[currentSpread].classList.remove('active');
      spreads[nextIdx].classList.add('active');
      currentSpread = nextIdx;
      updateUI();
    }, 280);

    setTimeout(() => {
      flipOverlay.classList.remove('flipping');
      flipLeaf.className = 'flip-leaf';
      flipFront.innerHTML = '';
      flipBack.innerHTML = '';
      isFlipping = false;
    }, 610);
  }

  function goToMobilePage(pageIndex) {
    const idx = Math.max(0, Math.min(pages.length - 1, pageIndex));
    currentMobilePage = idx;
    const width = viewport.clientWidth || window.innerWidth;
    viewport.scrollTo({ left: idx * width, behavior: reducedMotion ? 'auto' : 'smooth' });
    playPageSound();
    updateUI();
  }

  let scrollTimer = null;
  viewport.addEventListener('scroll', () => {
    if (!mobileMQ.matches) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const width = viewport.clientWidth || 1;
      const idx = Math.round(viewport.scrollLeft / width);
      if (idx !== currentMobilePage && idx >= 0 && idx < pages.length) {
        currentMobilePage = idx;
        currentSpread = Math.floor(idx / 2);
        updateUI();
      }
    }, 60);
  }, { passive: true });

  mobileMQ.addEventListener('change', () => {
    if (!mobileMQ.matches) {
      spreads.forEach((s, i) => s.classList.toggle('active', i === currentSpread));
    } else {
      goToMobilePage(currentSpread * 2);
    }
    updateUI();
  });

  // Navigation triggers
  prevArrow.addEventListener('click', () => goToSpread(currentSpread - 1));
  nextArrow.addEventListener('click', () => goToSpread(currentSpread + 1));
  cornerPrev.addEventListener('click', () => goToSpread(currentSpread - 1));
  cornerNext.addEventListener('click', () => goToSpread(currentSpread + 1));

  document.querySelectorAll('[data-spread], [data-go-spread]').forEach(el => {
    el.addEventListener('click', e => {
      if (el.tagName === 'A') e.preventDefault();
      const target = Number(el.dataset.goSpread ?? el.dataset.spread);
      goToSpread(target);
    });
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (mobileMQ.matches) goToMobilePage(currentMobilePage + 1);
      else goToSpread(currentSpread + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (mobileMQ.matches) goToMobilePage(currentMobilePage - 1);
      else goToSpread(currentSpread - 1);
    } else if (e.key === 'Home') {
      goToSpread(0);
    } else if (e.key === 'End') {
      goToSpread(spreads.length - 1);
    } else if (/^[1-7]$/.test(e.key)) {
      goToSpread(Number(e.key) - 1);
    }
  });

  updateUI();

  // ── KAGAZAI DIAGRAM SWITCH ──
  document.querySelectorAll('[data-kagaz-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.kagazTab;
      document.querySelectorAll('[data-kagaz-tab]').forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById('kagaz-editor').classList.toggle('active', target === 'editor');
      document.getElementById('kagaz-arch').classList.toggle('active', target === 'arch');
    });
  });

  // ── LIGHTBOX MODAL ──
  const plateModal = document.getElementById('plateModal');
  const plateModalImg = document.getElementById('plateModalImg');
  const plateModalCaption = document.getElementById('plateModalCaption');
  const closeModalBtn = document.getElementById('closeModalBtn');

  function closeModal() {
    plateModal.classList.remove('open');
  }

  document.querySelectorAll('[data-lightbox]').forEach(el => {
    el.addEventListener('click', () => {
      plateModalImg.src = el.dataset.lightbox;
      plateModalImg.alt = el.dataset.caption || 'Project preview';
      plateModalCaption.textContent = el.dataset.caption || 'Preview';
      plateModal.classList.add('open');
    });
  });

  closeModalBtn.addEventListener('click', closeModal);
  plateModal.addEventListener('click', e => {
    if (e.target === plateModal) closeModal();
  });

  // ── CLIPBOARD ──
  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied: ${text}`);
    } catch {
      showToast(text);
    }
  }
  document.getElementById('copyEmailHero')?.addEventListener('click', () => copyText('harshmishra.2803@gmail.com', 'Email'));
  document.getElementById('copyEmailFoot')?.addEventListener('click', () => copyText('harshmishra.2803@gmail.com', 'Email'));
  document.getElementById('copyPhoneFoot')?.addEventListener('click', () => copyText('+91-87074-23015', 'Phone'));

  // ── CONTACT FORM ──
  const contactForm = document.getElementById('contactForm');
  const successState = document.getElementById('successState');
  const fname = document.getElementById('fname');
  const femail = document.getElementById('femail');
  const fmsg = document.getElementById('fmsg');
  const msgCount = document.getElementById('msgCount');

  fmsg?.addEventListener('input', () => {
    if (fmsg.value.length > 500) fmsg.value = fmsg.value.slice(0, 500);
    msgCount.textContent = `${fmsg.value.length}/500`;
  });

  contactForm?.addEventListener('submit', e => {
    e.preventDefault();
    const checks = [
      ['fg-name', fname.value.trim().length > 0],
      ['fg-email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(femail.value.trim())],
      ['fg-msg', fmsg.value.trim().length > 0]
    ];
    let ok = true;
    checks.forEach(([id, valid]) => {
      document.getElementById(id).classList.toggle('has-error', !valid);
      if (!valid) ok = false;
    });
    if (!ok) return;

    const subject = encodeURIComponent(`Portfolio Inquiry from ${fname.value.trim()}`);
    const body = encodeURIComponent(`${fmsg.value.trim()}\n\n— ${fname.value.trim()} (${femail.value.trim()})`);
    window.open(`mailto:harshmishra.2803@gmail.com?subject=${subject}&body=${body}`, '_blank');
    contactForm.style.display = 'none';
    successState.style.display = 'block';
    showToast('Opening your mail app…');
  });

  document.getElementById('resetForm')?.addEventListener('click', () => {
    successState.style.display = 'none';
    contactForm.style.display = 'flex';
    fname.value = '';
    femail.value = '';
    fmsg.value = '';
    msgCount.textContent = '0/500';
  });

  // ── LIVE GITHUB ACTIVITY ──
  async function loadGitHub() {
    const container = document.getElementById('ghDashboard');
    if (!container) return;
    try {
      const res = await fetch('https://github-contributions-api.jogruber.de/v4/HarshMishra2803?y=last');
      if (!res.ok) throw new Error('API error');
      const data = await res.json();
      const contribs = data.contributions || [];
      const total = data.total?.lastYear ?? contribs.reduce((s, d) => s + d.count, 0);

      const months = Array.from({ length: 12 }, (_, mIdx) =>
        contribs.filter(d => new Date(d.date).getMonth() === mIdx).reduce((s, d) => s + d.count, 0)
      );
      const maxM = Math.max(...months, 1);
      const labels = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

      const recent = contribs.slice(-34 * 7);
      const weeks = [];
      for (let i = 0; i < recent.length; i += 7) weeks.push(recent.slice(i, i + 7));

      const cells = weeks
        .map(w => w.map(d => {
          const lvl = d.count > 0 ? `l${Math.min(Math.max(d.level, 1), 4)}` : '';
          return `<div class="gh-cell ${lvl}" title="${d.count} on ${d.date}"></div>`;
        }).join(''))
        .join('');

      container.innerHTML = `
        <div class="gh-head-metric">
          <div class="gh-big">${total}</div>
          <div class="gh-sub">contributions in the last year</div>
        </div>
        <div class="bar-chart">
          ${months.map((c, i) => `
            <div class="bar-col">
              <div class="bar" style="height:${Math.max((c / maxM) * 100, 5)}%" title="${c} contributions"></div>
              <span class="bar-lbl">${labels[i]}</span>
            </div>
          `).join('')}
        </div>
        <div class="github-grid" style="grid-template-columns:repeat(${weeks.length}, 1fr)">${cells}</div>
      `;
    } catch {
      container.innerHTML = `
        <div class="gh-head-metric">
          <div class="gh-sub">Live GitHub contribution data unavailable offline. Visit github.com/HarshMishra2803 to inspect commit history.</div>
        </div>
      `;
    }
  }

  loadGitHub();
})();
