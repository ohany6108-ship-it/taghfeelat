/* ==========================================================================
   تغفيلات — Application Logic
   Password Gate (2011) + Google Sign-In + Anti-Capture Shield +
   Gallery + Admin Dashboard (Photos & User Ban/Unban with Reason/Duration)
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'taghfeelat_state_v1';
  const SESSION_UNLOCK_KEY = 'taghfeelat_unlocked';
  const SESSION_USER_KEY = 'taghfeelat_current_user_email';

  const CATEGORIES = ['الكل', 'تغفيلات أصحاب', 'لحظات مضحكة', 'مواقف مفاجئة', 'أخرى'];

  const DURATION_MAP = {
    '15m': { label: '15 دقيقة', ms: 15 * 60 * 1000 },
    '1h': { label: 'ساعة واحدة', ms: 60 * 60 * 1000 },
    '6h': { label: '6 ساعات', ms: 6 * 60 * 60 * 1000 },
    '24h': { label: '24 ساعة', ms: 24 * 60 * 60 * 1000 },
    '3d': { label: '3 أيام', ms: 3 * 24 * 60 * 60 * 1000 },
    '7d': { label: '7 أيام', ms: 7 * 24 * 60 * 60 * 1000 },
    '30d': { label: '30 يوماً', ms: 30 * 24 * 60 * 60 * 1000 },
    permanent: { label: 'حظر دائم', ms: null }
  };

  function defaultState() {
    return {
      settings: {
        sitePassword: '2011',
        blurShield: true,
        watermarkEnabled: true,
        blockShortcuts: true,
        googleClientId: ''
      },
      photos: [
        {
          id: 'ph-1',
          title: 'تغفيلة القهوة في نص القعدة',
          category: 'تغفيلات أصحاب',
          description: 'كان بيقول مش نعسان خالص... وفجأة الكاميرا لقطته!',
          src: 'assets/sample-cafe.jpg',
          createdAt: Date.now() - 1000 * 60 * 60 * 48
        },
        {
          id: 'ph-2',
          title: 'صدمة الجول الأخير في البلايستيشن',
          category: 'لحظات مضحكة',
          description: 'الدراع طار من إيده في الدقيقة 90 والكل ميت ضحك.',
          src: 'assets/sample-gaming.jpg',
          createdAt: Date.now() - 1000 * 60 * 60 * 24
        },
        {
          id: 'ph-3',
          title: 'غفوة الطريق السريع',
          category: 'مواقف مفاجئة',
          description: 'قال هسهر معاكم طول السفر، نام بعد أول 10 دقايق.',
          src: 'assets/sample-roadtrip.jpg',
          createdAt: Date.now() - 1000 * 60 * 60 * 6
        }
      ],
      users: [
        {
          email: 'admin@taghfeelat.app',
          name: 'مدير تغفيلات',
          role: 'admin',
          color: '#0891b2',
          ban: null
        },
        {
          email: 'ahmed.ali@gmail.com',
          name: 'أحمد علي',
          role: 'user',
          color: '#059669',
          ban: null
        },
        {
          email: 'omar.hassan@gmail.com',
          name: 'عمر حسن',
          role: 'user',
          color: '#d97706',
          ban: null
        },
        {
          email: 'youssef.samir@gmail.com',
          name: 'يوسف سمير',
          role: 'user',
          color: '#db2777',
          ban: {
            reason: 'محاولة التقاط شاشة أثناء تصفح الألبوم',
            durationLabel: '24 ساعة',
            bannedAt: Date.now() - 1000 * 60 * 30,
            expiresAt: Date.now() + 1000 * 60 * 60 * 23.5
          }
        }
      ],
      logs: [
        {
          id: 'log-1',
          time: Date.now() - 1000 * 60 * 35,
          email: 'youssef.samir@gmail.com',
          action: 'الضغط على زر PrintScreen'
        }
      ]
    };
  }

  let state = null;
  let activeCategory = 'الكل';
  let searchQuery = '';
  let currentView = 'gallery';
  let currentAdminTab = 'photos';
  let pendingUploadDataUrl = null;
  let banTargetEmail = null;
  let lightboxIndex = -1;
  let countdownTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.settings && Array.isArray(parsed.photos) && Array.isArray(parsed.users)) {
          return parsed;
        }
      }
    } catch (_) {
      // Fallback to defaults if storage corrupted
    }
    const fresh = defaultState();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch (_) {}
    return fresh;
  }

  state = loadState();

  function saveState(next = state) {
    state = next;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      if (document.getElementById('toast-container')) {
        showToast('مساحة التخزين ممتلئة — جرب حذف صور قديمة أو رفع صور أصغر.', 'danger');
      }
    }
  }

  function getCurrentUser() {
    const email = sessionStorage.getItem(SESSION_USER_KEY);
    if (!email) return null;
    return state.users.find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
  }

  function isUserBanned(user) {
    if (!user || !user.ban) return false;
    if (user.ban.expiresAt === null) return true; // Permanent
    if (Date.now() < user.ban.expiresAt) return true;
    // Expired automatically
    user.ban = null;
    saveState();
    return false;
  }

  function formatRelativeDate(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function formatTimeStamp(ts) {
    return new Date(ts).toLocaleString('ar-EG', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function formatRemaining(ms) {
    if (ms <= 0) return 'انتهت مدة الحظر';
    const totalSec = Math.floor(ms / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const pad = n => String(n).padStart(2, '0');
    return days > 0 ? `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}` : `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }

  function initialLetter(name) {
    return (name || 'م').trim().charAt(0).toUpperCase();
  }

  function randomColor(seed) {
    const palette = ['#0891b2', '#059669', '#d97706', '#2563eb', '#db2777', '#0d9488'];
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str ?? '';
    return div.innerHTML;
  }

  // ==========================================================================
  // Toasts
  // ==========================================================================
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 250ms ease';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  // ==========================================================================
  // Security & Anti-Capture Protection System
  // ==========================================================================
  function logSecurityEvent(action) {
    const user = getCurrentUser();
    state.logs.unshift({
      id: 'log-' + Date.now(),
      time: Date.now(),
      email: user ? user.email : 'زائر غير مسجل',
      action
    });
    if (state.logs.length > 50) state.logs.length = 50;
    saveState();
    if (currentView === 'admin') renderAdminLogs();
  }

  function showSecurityShield(reasonText) {
    if (!isProtectionActiveNow()) return;
    document.getElementById('shield-reason').textContent = reasonText;
    document.getElementById('security-shield').classList.remove('hidden');
  }

  function hideSecurityShield() {
    document.getElementById('security-shield').classList.add('hidden');
  }

  function isProtectionActiveNow() {
    const shell = document.getElementById('app-shell');
    return !shell.classList.contains('hidden') && currentView === 'gallery';
  }

  function buildWatermarkHtml() {
    if (!state.settings.watermarkEnabled) return '';
    const user = getCurrentUser();
    const stamp = user ? `${user.name} • ${user.email}` : 'تغفيلات • محمي';
    const timeLabel = new Date().toLocaleDateString('ar-EG');
    let cells = '';
    for (let i = 0; i < 9; i++) {
      cells += `<span class="watermark-text">${escapeHtml(stamp)} · ${timeLabel}</span>`;
    }
    return cells;
  }

  function applyProtectionClasses() {
    const active = isProtectionActiveNow();
    document.body.classList.toggle('protection-active', active);
    document.body.classList.toggle('watermark-off', !state.settings.watermarkEnabled);
  }

  function bindProtectionListeners() {
    document.getElementById('shield-resume-btn').addEventListener('click', hideSecurityShield);

    // Right-click block on protected gallery
    document.addEventListener('contextmenu', e => {
      if (isProtectionActiveNow() && state.settings.blockShortcuts) {
        e.preventDefault();
        logSecurityEvent('محاولة الضغط بكليك يمين');
        showToast('⚠️ غير مسموح بحفظ أو نسخ الصور في تغفيلات', 'warning');
      }
    });

    // Drag image block
    document.addEventListener('dragstart', e => {
      if (isProtectionActiveNow() && e.target.tagName === 'IMG') {
        e.preventDefault();
      }
    });

    // Keyboard shortcut interception
    document.addEventListener('keydown', e => {
      if (!isProtectionActiveNow() || !state.settings.blockShortcuts) return;

      const key = (e.key || '').toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      const isPrintScreen = e.key === 'PrintScreen';
      const isDevTools =
        e.key === 'F12' ||
        (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key));
      const isSaveOrPrint = ctrlOrMeta && ['s', 'p', 'u'].includes(key);
      const isMacShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(key);

      if (isPrintScreen || isDevTools || isSaveOrPrint || isMacShot) {
        e.preventDefault();
        try {
          if (isPrintScreen && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText('ممنوع التقاط الشاشة - موقع تغفيلات محمي');
          }
        } catch (_) {}

        const reasonMap = isPrintScreen || isMacShot
          ? 'تم رصد محاولة التقاط لقطة شاشة (Screenshot)'
          : isDevTools
            ? 'تم رصد محاولة فتح أدوات المطور'
            : 'تم رصد محاولة حفظ أو طباعة الصفحة';

        logSecurityEvent(reasonMap);
        showSecurityShield(reasonMap + ' — تم إخفاء المحتوى فوراً.');
        showToast('⚠️ ' + reasonMap, 'danger');
      }
    });

    // Tab hidden / minimized
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && isProtectionActiveNow() && state.settings.blurShield) {
        logSecurityEvent('مغادرة تبويب المعرض أو تصغير المتصفح');
        showSecurityShield('تم مغادرة الصفحة — تم تفعيل درع الحماية لمنع تصوير الشاشة.');
      }
    });

    // Window loses focus (Snipping tool / screen recorder popup)
    window.addEventListener('blur', () => {
      if (isProtectionActiveNow() && state.settings.blurShield) {
        showSecurityShield('فقدت النافذة التركيز — قد يكون هناك برنامج تصوير شاشة يعمل.');
      }
    });

    // Lightbox keyboard nav
    document.addEventListener('keydown', e => {
      if (document.getElementById('lightbox-modal').classList.contains('hidden')) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft') navigateLightbox(1);
      if (e.key === 'ArrowRight') navigateLightbox(-1);
    });
  }

  // ==========================================================================
  // Screen Routing
  // ==========================================================================
  function showOnlyScreen(id) {
    ['gate-screen', 'auth-screen', 'ban-screen', 'app-shell'].forEach(secId => {
      document.getElementById(secId).classList.toggle('hidden', secId !== id);
    });
    if (id !== 'ban-screen' && countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    applyProtectionClasses();
  }

  function routeApp() {
    const unlocked = sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
    if (!unlocked) {
      showOnlyScreen('gate-screen');
      return;
    }

    const user = getCurrentUser();
    if (!user) {
      showOnlyScreen('auth-screen');
      maybeRenderRealGoogleButton();
      return;
    }

    if (isUserBanned(user)) {
      renderBanScreen(user);
      showOnlyScreen('ban-screen');
      return;
    }

    showOnlyScreen('app-shell');
    updateHeaderUser(user);
    setView(currentView === 'admin' && user.role === 'admin' ? 'admin' : 'gallery');
  }

  function updateHeaderUser(user) {
    const avatar = document.getElementById('header-user-avatar');
    avatar.textContent = initialLetter(user.name);
    avatar.style.background = user.color || randomColor(user.email);
    document.getElementById('header-user-name').textContent = user.name;

    const isAdmin = user.role === 'admin';
    document.getElementById('header-role-tag').classList.toggle('hidden', !isAdmin);
    document.getElementById('tab-admin-btn').classList.toggle('hidden', !isAdmin);
    document.getElementById('quick-add-photo-btn').classList.toggle('hidden', !isAdmin);
  }

  function setView(view) {
    currentView = view;
    document.getElementById('gallery-view').classList.toggle('hidden', view !== 'gallery');
    document.getElementById('admin-view').classList.toggle('hidden', view !== 'admin');
    document.getElementById('tab-gallery-btn').classList.toggle('active', view === 'gallery');
    document.getElementById('tab-admin-btn').classList.toggle('active', view === 'admin');
    applyProtectionClasses();

    if (view === 'gallery') {
      renderGallery();
    } else {
      renderAdminDashboard();
    }
  }

  // ==========================================================================
  // 1) Password Gate
  // ==========================================================================
  function bindGate() {
    const form = document.getElementById('gate-form');
    const input = document.getElementById('gate-password');
    const errorEl = document.getElementById('gate-error');
    const card = document.getElementById('gate-card');
    const toggleBtn = document.getElementById('toggle-password-vis');

    toggleBtn.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
    });

    function normalizeDigits(str) {
      return (str || '')
        .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
        .trim();
    }

    form.addEventListener('submit', e => {
      e.preventDefault();
      const val = normalizeDigits(input.value);
      const expected = normalizeDigits(state.settings.sitePassword);
      if (val === expected) {
        errorEl.classList.add('hidden');
        try {
          sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
        } catch (_) {}
        input.value = '';
        showToast('تم فتح القفل بنجاح', 'success');
        routeApp();
      } else {
        errorEl.classList.remove('hidden');
        card.classList.remove('shake');
        void card.offsetWidth;
        card.classList.add('shake');
        input.select();
      }
    });
  }

  // ==========================================================================
  // 2) Google Sign-In (Real GIS optional + built-in Google picker)
  // ==========================================================================
  function maybeRenderRealGoogleButton() {
    const container = document.getElementById('real-gis-container');
    container.innerHTML = '';
    const clientId = (state.settings.googleClientId || '').trim();
    if (!clientId) return;

    if (!document.getElementById('gis-script')) {
      const s = document.createElement('script');
      s.id = 'gis-script';
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => initGoogleGis(clientId, container);
      document.head.appendChild(s);
    } else if (window.google && window.google.accounts) {
      initGoogleGis(clientId, container);
    }
  }

  function initGoogleGis(clientId, container) {
    try {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: response => {
          const payload = parseJwt(response.credential);
          if (payload && payload.email) {
            signInWithAccount({
              email: payload.email,
              name: payload.name || payload.email.split('@')[0],
              role: payload.email === 'admin@taghfeelat.app' ? 'admin' : 'user'
            });
          }
        }
      });
      window.google.accounts.id.renderButton(container, {
        theme: 'filled_black',
        size: 'large',
        text: 'signin_with',
        shape: 'pill'
      });
    } catch (_) {}
  }

  function parseJwt(token) {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(
        atob(base64)
          .split('')
          .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
          .join('')
      );
      return JSON.parse(jsonPayload);
    } catch (_) {
      return null;
    }
  }

  function openGoogleModal() {
    const list = document.getElementById('google-acct-list');
    list.innerHTML = state.users
      .map(u => {
        const banned = isUserBanned(u);
        return `
          <button type="button" class="google-acct-item" data-email="${escapeHtml(u.email)}">
            <div class="user-cell">
              <span class="user-avatar" style="background:${u.color || randomColor(u.email)}; width:36px; height:36px;">${escapeHtml(initialLetter(u.name))}</span>
              <div>
                <div style="font-weight:700; font-size:0.92rem;">${escapeHtml(u.name)}</div>
                <div class="user-email-sub">${escapeHtml(u.email)}</div>
              </div>
            </div>
            <div>
              ${
                u.role === 'admin'
                  ? '<span class="role-tag">المدير</span>'
                  : banned
                    ? '<span class="status-badge status-banned">محظور</span>'
                    : '<span class="status-badge status-active">نشط</span>'
              }
            </div>
          </button>
        `;
      })
      .join('');

    list.querySelectorAll('.google-acct-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const email = btn.getAttribute('data-email');
        const user = state.users.find(u => u.email === email);
        if (user) {
          closeGoogleModal();
          signInWithAccount(user);
        }
      });
    });

    document.getElementById('google-modal').classList.remove('hidden');
  }

  function closeGoogleModal() {
    document.getElementById('google-modal').classList.add('hidden');
  }

  function signInWithAccount({ email, name, role = 'user' }) {
    const normalized = email.trim().toLowerCase();
    let existing = state.users.find(u => u.email.toLowerCase() === normalized);
    if (!existing) {
      existing = {
        email: normalized,
        name: name.trim(),
        role,
        color: randomColor(normalized),
        ban: null
      };
      state.users.push(existing);
      saveState();
    }

    sessionStorage.setItem(SESSION_USER_KEY, existing.email);
    showToast(`أهلاً بك، ${existing.name}`, 'success');
    routeApp();
  }

  // ==========================================================================
  // 3) Ban Screen
  // ==========================================================================
  function renderBanScreen(user) {
    document.getElementById('ban-user-email').textContent = user.email;
    document.getElementById('ban-reason-text').textContent = user.ban.reason;
    document.getElementById('ban-duration-text').textContent = user.ban.durationLabel;

    const countdownEl = document.getElementById('ban-countdown');
    const tick = () => {
      if (!user.ban || user.ban.expiresAt === null) {
        countdownEl.textContent = 'حظر دائم';
        return;
      }
      const left = user.ban.expiresAt - Date.now();
      if (left <= 0) {
        user.ban = null;
        saveState();
        routeApp();
        return;
      }
      countdownEl.textContent = formatRemaining(left);
    };

    tick();
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(tick, 1000);
  }

  // ==========================================================================
  // 4) Gallery & Lightbox
  // ==========================================================================
  function getFilteredPhotos() {
    const q = searchQuery.trim().toLowerCase();
    return state.photos.filter(ph => {
      const catOk = activeCategory === 'الكل' || ph.category === activeCategory;
      const qOk =
        !q ||
        ph.title.toLowerCase().includes(q) ||
        (ph.description || '').toLowerCase().includes(q) ||
        ph.category.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }

  function renderFilterPills() {
    const wrap = document.getElementById('filter-pills');
    wrap.innerHTML = CATEGORIES.map(
      cat =>
        `<button type="button" class="pill-btn ${cat === activeCategory ? 'active' : ''}" data-cat="${escapeHtml(cat)}">${escapeHtml(cat)}</button>`
    ).join('');

    wrap.querySelectorAll('.pill-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activeCategory = btn.getAttribute('data-cat');
        renderFilterPills();
        renderGallery();
      });
    });
  }

  function renderGallery() {
    renderFilterPills();
    const grid = document.getElementById('gallery-grid');
    const list = getFilteredPhotos();

    if (!list.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <strong>لا توجد صور مطابقة حالياً</strong>
          <p style="font-size:0.86rem; margin-top:6px;">يمكن للمدير إضافة صور جديدة من لوحة التحكم.</p>
        </div>
      `;
      return;
    }

    const watermarkHtml = buildWatermarkHtml();

    grid.innerHTML = list
      .map(
        (ph, idx) => `
        <article class="photo-card" data-idx="${idx}">
          <div class="protected-media">
            <img src="${escapeHtml(ph.src)}" alt="${escapeHtml(ph.title)}" loading="lazy" />
            <div class="watermark-layer">${watermarkHtml}</div>
            <div class="media-shield-glass"></div>
          </div>
          <div class="photo-meta">
            <div class="photo-meta-top">
              <h3 class="photo-title">${escapeHtml(ph.title)}</h3>
              <span class="cat-badge">${escapeHtml(ph.category)}</span>
            </div>
            ${ph.description ? `<p class="photo-desc">${escapeHtml(ph.description)}</p>` : ''}
            <span class="photo-date">${formatRelativeDate(ph.createdAt)}</span>
          </div>
        </article>
      `
      )
      .join('');

    grid.querySelectorAll('.photo-card').forEach(card => {
      card.addEventListener('click', () => {
        openLightbox(Number(card.getAttribute('data-idx')));
      });
    });
  }

  function openLightbox(idx) {
    const list = getFilteredPhotos();
    if (!list[idx]) return;
    lightboxIndex = idx;
    const ph = list[idx];
    document.getElementById('lightbox-img').src = ph.src;
    document.getElementById('lightbox-img').alt = ph.title;
    document.getElementById('lightbox-title').textContent = ph.title;
    document.getElementById('lightbox-desc').textContent = ph.description || '';
    document.getElementById('lightbox-category').textContent = ph.category;
    document.getElementById('lightbox-watermark').innerHTML = buildWatermarkHtml();
    document.getElementById('lightbox-modal').classList.remove('hidden');
  }

  function closeLightbox() {
    document.getElementById('lightbox-modal').classList.add('hidden');
    lightboxIndex = -1;
  }

  function navigateLightbox(step) {
    const list = getFilteredPhotos();
    if (!list.length) return;
    const next = (lightboxIndex + step + list.length) % list.length;
    openLightbox(next);
  }

  // ==========================================================================
  // 5) Admin Dashboard
  // ==========================================================================
  function renderAdminDashboard() {
    const activeBans = state.users.filter(u => isUserBanned(u)).length;
    document.getElementById('stat-photos').textContent = state.photos.length;
    document.getElementById('stat-users').textContent = state.users.length;
    document.getElementById('stat-banned').textContent = activeBans;
    document.getElementById('stat-incidents').textContent = state.logs.length;

    document.querySelectorAll('.admin-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-admin-tab') === currentAdminTab);
    });
    document.getElementById('admin-tab-photos').classList.toggle('hidden', currentAdminTab !== 'photos');
    document.getElementById('admin-tab-users').classList.toggle('hidden', currentAdminTab !== 'users');
    document.getElementById('admin-tab-settings').classList.toggle('hidden', currentAdminTab !== 'settings');

    renderAdminPhotos();
    renderAdminUsers();
    renderAdminSettings();
    renderAdminLogs();
  }

  function renderAdminPhotos() {
    document.getElementById('admin-photos-count').textContent = state.photos.length;
    const listEl = document.getElementById('admin-photo-list');
    if (!state.photos.length) {
      listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">لا توجد صور بعد — أضف أول صورة من النموذج بالأعلى.</div>`;
      return;
    }

    listEl.innerHTML = state.photos
      .map(
        ph => `
        <div class="admin-photo-item">
          <img src="${escapeHtml(ph.src)}" alt="${escapeHtml(ph.title)}" />
          <div class="admin-photo-body">
            <div style="display:flex; justify-content:space-between; gap:8px; align-items:center;">
              <strong style="font-size:0.9rem;">${escapeHtml(ph.title)}</strong>
              <span class="cat-badge">${escapeHtml(ph.category)}</span>
            </div>
            <button type="button" class="btn btn-danger btn-sm btn-block" data-delete-photo="${escapeHtml(ph.id)}">حذف الصورة</button>
          </div>
        </div>
      `
      )
      .join('');

    listEl.querySelectorAll('[data-delete-photo]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-delete-photo');
        state.photos = state.photos.filter(p => p.id !== id);
        saveState();
        showToast('تم حذف الصورة من تغفيلات', 'success');
        renderAdminDashboard();
      });
    });
  }

  function renderAdminUsers() {
    const tbody = document.getElementById('users-table-body');
    tbody.innerHTML = state.users
      .map(u => {
        const banned = isUserBanned(u);
        const banDetail = banned
          ? `
            <div style="font-weight:700; color:#fecdd3; font-size:0.84rem;">${escapeHtml(u.ban.reason)}</div>
            <div class="ban-detail-sub">${u.ban.expiresAt === null ? 'حظر دائم' : 'متبقي: ' + formatRemaining(u.ban.expiresAt - Date.now())}</div>
          `
          : '<span style="color:var(--text-muted);">—</span>';

        const actionBtn =
          u.role === 'admin'
            ? '<span style="font-size:0.8rem; color:var(--text-muted);">حساب المدير</span>'
            : banned
              ? `<button type="button" class="btn btn-success btn-sm" data-unban-email="${escapeHtml(u.email)}">إلغاء الحظر</button>`
              : `<button type="button" class="btn btn-danger btn-sm" data-ban-email="${escapeHtml(u.email)}">حظر</button>`;

        return `
          <tr>
            <td>
              <div class="user-cell">
                <span class="user-avatar" style="background:${u.color || randomColor(u.email)};">${escapeHtml(initialLetter(u.name))}</span>
                <div>
                  <div style="font-weight:700;">${escapeHtml(u.name)}</div>
                  <div class="user-email-sub">${escapeHtml(u.email)}</div>
                </div>
              </div>
            </td>
            <td>${u.role === 'admin' ? '<span class="role-tag">مدير</span>' : 'عضو'}</td>
            <td>
              ${
                banned
                  ? '<span class="status-badge status-banned">محظور</span>'
                  : '<span class="status-badge status-active">نشط</span>'
              }
            </td>
            <td>${banDetail}</td>
            <td>${actionBtn}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-ban-email]').forEach(btn => {
      btn.addEventListener('click', () => openBanModal(btn.getAttribute('data-ban-email')));
    });

    tbody.querySelectorAll('[data-unban-email]').forEach(btn => {
      btn.addEventListener('click', () => {
        const email = btn.getAttribute('data-unban-email');
        const user = state.users.find(u => u.email === email);
        if (user) {
          user.ban = null;
          saveState();
          showToast(`تم إلغاء الحظر عن ${user.name}`, 'success');
          renderAdminDashboard();
        }
      });
    });
  }

  function renderAdminSettings() {
    document.getElementById('setting-blur-shield').checked = !!state.settings.blurShield;
    document.getElementById('setting-watermark').checked = !!state.settings.watermarkEnabled;
    document.getElementById('setting-shortcuts').checked = !!state.settings.blockShortcuts;
    document.getElementById('setting-site-password').value = state.settings.sitePassword;
    document.getElementById('setting-google-client-id').value = state.settings.googleClientId || '';
  }

  function renderAdminLogs() {
    const tbody = document.getElementById('logs-table-body');
    if (!state.logs.length) {
      tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:var(--text-muted); padding:24px;">لا توجد محاولات تصوير مسجلة</td></tr>';
      return;
    }
    tbody.innerHTML = state.logs
      .map(
        l => `
        <tr>
          <td style="white-space:nowrap; color:var(--text-secondary);">${formatTimeStamp(l.time)}</td>
          <td style="direction:ltr; text-align:right;">${escapeHtml(l.email)}</td>
          <td style="color:#fde68a; font-weight:700;">${escapeHtml(l.action)}</td>
        </tr>
      `
      )
      .join('');
  }

  // Ban Modal
  function openBanModal(email) {
    const user = state.users.find(u => u.email === email);
    if (!user) return;
    banTargetEmail = email;
    document.getElementById('ban-target-name').textContent = `${user.name} (${user.email})`;
    document.getElementById('ban-reason-input').value = '';
    document.getElementById('ban-duration-select').value = '24h';
    document.getElementById('custom-hours-wrap').classList.add('hidden');
    document.getElementById('ban-modal').classList.remove('hidden');
  }

  function closeBanModal() {
    banTargetEmail = null;
    document.getElementById('ban-modal').classList.add('hidden');
  }

  // Compress uploaded image via canvas for safe localStorage persistence
  function readAndCompressImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 960;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.round(width * ratio);
            height = Math.round(height * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function bindUploadControls() {
    const dropzone = document.getElementById('photo-dropzone');
    const fileInput = document.getElementById('photo-file-input');
    const preview = document.getElementById('dropzone-preview');
    const label = document.getElementById('dropzone-label');
    const urlInput = document.getElementById('photo-url-input');

    const handleFile = async file => {
      if (!file || !file.type.startsWith('image/')) {
        showToast('يرجى اختيار ملف صورة صالح', 'warning');
        return;
      }
      try {
        pendingUploadDataUrl = await readAndCompressImage(file);
        preview.src = pendingUploadDataUrl;
        preview.classList.remove('hidden');
        label.classList.add('hidden');
        urlInput.value = '';
      } catch (_) {
        showToast('تعذر قراءة الصورة', 'danger');
      }
    };

    dropzone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', e => handleFile(e.target.files[0]));

    dropzone.addEventListener('dragover', e => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone.addEventListener('drop', e => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      handleFile(e.dataTransfer.files[0]);
    });

    document.getElementById('add-photo-form').addEventListener('submit', e => {
      e.preventDefault();
      const title = document.getElementById('photo-title-input').value.trim();
      const category = document.getElementById('photo-category-input').value;
      const description = document.getElementById('photo-desc-input').value.trim();
      const urlVal = urlInput.value.trim();
      const src = pendingUploadDataUrl || urlVal;

      if (!src) {
        showToast('اختر صورة من جهازك أو أدخل رابط صورة', 'warning');
        return;
      }

      state.photos.unshift({
        id: 'ph-' + Date.now(),
        title,
        category,
        description,
        src,
        createdAt: Date.now()
      });
      saveState();

      // Reset form
      e.target.reset();
      pendingUploadDataUrl = null;
      preview.src = '';
      preview.classList.add('hidden');
      label.classList.remove('hidden');

      showToast('تمت إضافة الصورة إلى تغفيلات بنجاح', 'success');
      renderAdminDashboard();
    });
  }

  // ==========================================================================
  // Init & Global Event Wiring
  // ==========================================================================
  function init() {
    bindGate();
    bindProtectionListeners();
    bindUploadControls();

    // Auth screen buttons
    document.getElementById('google-signin-btn').addEventListener('click', openGoogleModal);
    document.getElementById('close-google-modal').addEventListener('click', closeGoogleModal);
    document.getElementById('relock-from-auth').addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      routeApp();
    });

    document.getElementById('custom-google-form').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('custom-google-name').value;
      const email = document.getElementById('custom-google-email').value;
      closeGoogleModal();
      signInWithAccount({ email, name, role: 'user' });
      e.target.reset();
    });

    // Ban screen
    document.getElementById('ban-logout-btn').addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_USER_KEY);
      routeApp();
    });

    // Header navigation
    document.getElementById('nav-brand-home').addEventListener('click', () => setView('gallery'));
    document.getElementById('tab-gallery-btn').addEventListener('click', () => setView('gallery'));
    document.getElementById('tab-admin-btn').addEventListener('click', () => setView('admin'));
    document.getElementById('quick-add-photo-btn').addEventListener('click', () => {
      currentAdminTab = 'photos';
      setView('admin');
    });

    document.getElementById('lock-site-btn').addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      routeApp();
    });
    document.getElementById('logout-btn').addEventListener('click', () => {
      sessionStorage.removeItem(SESSION_USER_KEY);
      routeApp();
    });

    // Search
    document.getElementById('gallery-search').addEventListener('input', e => {
      searchQuery = e.target.value;
      renderGallery();
    });

    // Lightbox controls
    document.getElementById('close-lightbox-btn').addEventListener('click', closeLightbox);
    document.getElementById('lightbox-prev').addEventListener('click', () => navigateLightbox(-1));
    document.getElementById('lightbox-next').addEventListener('click', () => navigateLightbox(1));
    document.getElementById('lightbox-modal').addEventListener('click', e => {
      if (e.target.id === 'lightbox-modal') closeLightbox();
    });

    // Admin tabs
    document.querySelectorAll('.admin-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        currentAdminTab = btn.getAttribute('data-admin-tab');
        renderAdminDashboard();
      });
    });

    // Ban modal controls
    document.getElementById('close-ban-modal').addEventListener('click', closeBanModal);
    document.getElementById('cancel-ban-btn').addEventListener('click', closeBanModal);
    document.querySelectorAll('.chip-btn').forEach(chip => {
      chip.addEventListener('click', () => {
        document.getElementById('ban-reason-input').value = chip.getAttribute('data-reason');
      });
    });
    document.getElementById('ban-duration-select').addEventListener('change', e => {
      document.getElementById('custom-hours-wrap').classList.toggle('hidden', e.target.value !== 'custom');
    });
    document.getElementById('ban-user-form').addEventListener('submit', e => {
      e.preventDefault();
      const user = state.users.find(u => u.email === banTargetEmail);
      if (!user) return;
      const reason = document.getElementById('ban-reason-input').value.trim();
      const durKey = document.getElementById('ban-duration-select').value;
      let expiresAt = null;
      let durationLabel = 'حظر دائم';

      if (durKey === 'custom') {
        const hrs = Math.max(1, parseInt(document.getElementById('ban-custom-hours').value, 10) || 1);
        expiresAt = Date.now() + hrs * 3600 * 1000;
        durationLabel = `${hrs} ساعة`;
      } else {
        const meta = DURATION_MAP[durKey];
        durationLabel = meta.label;
        expiresAt = meta.ms === null ? null : Date.now() + meta.ms;
      }

      user.ban = {
        reason,
        durationLabel,
        bannedAt: Date.now(),
        expiresAt
      };
      saveState();
      closeBanModal();
      showToast(`تم حظر ${user.name} (${durationLabel})`, 'danger');
      renderAdminDashboard();
    });

    // Settings
    document.getElementById('setting-blur-shield').addEventListener('change', e => {
      state.settings.blurShield = e.target.checked;
      saveState();
      showToast('تم تحديث إعداد درع الحماية', 'success');
    });
    document.getElementById('setting-watermark').addEventListener('change', e => {
      state.settings.watermarkEnabled = e.target.checked;
      saveState();
      applyProtectionClasses();
      showToast('تم تحديث إعداد العلامة المائية', 'success');
    });
    document.getElementById('setting-shortcuts').addEventListener('change', e => {
      state.settings.blockShortcuts = e.target.checked;
      saveState();
      showToast('تم تحديث إعداد حظر الاختصارات', 'success');
    });
    document.getElementById('save-password-btn').addEventListener('click', () => {
      const val = document.getElementById('setting-site-password').value.trim();
      if (!val) return showToast('أدخل كلمة مرور صالحة', 'warning');
      state.settings.sitePassword = val;
      saveState();
      showToast('تم تحديث كلمة مرور الموقع', 'success');
    });
    document.getElementById('save-google-btn').addEventListener('click', () => {
      state.settings.googleClientId = document.getElementById('setting-google-client-id').value.trim();
      saveState();
      showToast('تم حفظ Google Client ID', 'success');
    });
    document.getElementById('clear-logs-btn').addEventListener('click', () => {
      state.logs = [];
      saveState();
      renderAdminDashboard();
      showToast('تم مسح سجل الحماية', 'success');
    });

    routeApp();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
