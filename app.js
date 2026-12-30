/* ==========================================================================
   تغفيلات — Application Logic v3 (Hardened Protection + Real Google OAuth)
   - No exposed admin accounts or demo pickers
   - Real Google Identity Services (GIS) login using device's Google account
   - Baked canvas watermarks (cannot be stripped via DOM inspection)
   - Strict payment-page blackout shield + hold-to-reveal privacy curtain
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'taghfeelat_state_v3';
  const SESSION_UNLOCK_KEY = 'taghfeelat_unlocked';
  const SESSION_USER_KEY = 'taghfeelat_current_user_email';
  const SESSION_OWNER_KEY = 'taghfeelat_owner_session';

  // ضع Google OAuth Client ID الخاص بك هنا للربط الدائم لجميع الأجهزة:
  const DEFAULT_GOOGLE_CLIENT_ID = '731970529504-0c2lqcjtds47ie6uhpumh0c23pagae5o.apps.googleusercontent.com';
  // الإيميلات المصرح لها برؤية لوحة التحكم فقط بعد تسجيل الدخول بـ Google:
  const DEFAULT_ADMIN_EMAILS = ['ohany6108@gmail.com'];
  // رمز المالك السري (لا يظهر في الواجهة لأي مستخدم):
  const OWNER_SECRET_CODE = '2011-admin';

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
        strictCurtain: true,
        googleClientId: DEFAULT_GOOGLE_CLIENT_ID,
        adminEmails: [...DEFAULT_ADMIN_EMAILS]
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
      users: [],
      logs: []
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
  let shieldLockTimer = null;
  let logoTapCount = 0;
  let logoTapResetTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.settings && Array.isArray(parsed.photos) && Array.isArray(parsed.users)) {
          if (!Array.isArray(parsed.settings.adminEmails)) {
            parsed.settings.adminEmails = [...DEFAULT_ADMIN_EMAILS];
          }
          if (typeof parsed.settings.strictCurtain !== 'boolean') {
            parsed.settings.strictCurtain = true;
          }
          if (!parsed.settings.googleClientId && DEFAULT_GOOGLE_CLIENT_ID) {
            parsed.settings.googleClientId = DEFAULT_GOOGLE_CLIENT_ID;
          }
          return parsed;
        }
      }
    } catch (_) {}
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
    } catch (_) {
      if (document.getElementById('toast-container')) {
        showToast('مساحة التخزين ممتلئة — جرب حذف صور قديمة أو رفع صور أصغر.', 'danger');
      }
    }
  }

  function normalizeDigits(str) {
    return (str || '')
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .trim();
  }

  function isOwnerSession() {
    try {
      return sessionStorage.getItem(SESSION_OWNER_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function isAdminEmail(email) {
    if (!email) return false;
    const normalized = email.trim().toLowerCase();
    return (state.settings.adminEmails || DEFAULT_ADMIN_EMAILS)
      .map(e => e.trim().toLowerCase())
      .includes(normalized);
  }

  function getCurrentUser() {
    if (isOwnerSession()) {
      return {
        email: (state.settings.adminEmails && state.settings.adminEmails[0]) || 'owner@local',
        name: 'المالك',
        role: 'admin',
        color: '#0891b2',
        ban: null
      };
    }
    let email = '';
    try {
      email = sessionStorage.getItem(SESSION_USER_KEY) || '';
    } catch (_) {}
    if (!email) return null;
    const found = state.users.find(u => u.email.toLowerCase() === email.toLowerCase());
    if (!found) return null;
    found.role = isAdminEmail(found.email) ? 'admin' : 'user';
    return found;
  }

  function isUserBanned(user) {
    if (!user || !user.ban || user.role === 'admin') return false;
    if (user.ban.expiresAt === null) return true;
    if (Date.now() < user.ban.expiresAt) return true;
    user.ban = null;
    saveState();
    return false;
  }

  function formatRelativeDate(ts) {
    return new Date(ts).toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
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
    for (let i = 0; i < (seed || '').length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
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
    if (!container) return;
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
  // Baked Canvas Photo Renderer (Watermark fused into pixels!)
  // ==========================================================================
  const imageCache = new Map();

  function loadImageForCanvas(src) {
    if (imageCache.has(src)) return Promise.resolve(imageCache.get(src));
    return new Promise((resolve, reject) => {
      const img = new Image();
      if (/^https?:\/\//i.test(src)) img.crossOrigin = 'anonymous';
      img.onload = () => {
        imageCache.set(src, img);
        resolve(img);
      };
      img.onerror = reject;
      img.src = src;
    });
  }

  function drawBakedWatermark(ctx, width, height) {
    if (!state.settings.watermarkEnabled) return;
    const user = getCurrentUser();
    const label = user ? `${user.name} • ${user.email}` : 'تغفيلات • محمي';
    const stamp = new Date().toLocaleString('ar-EG', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });

    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-0.42);
    const fontSize = Math.max(13, Math.round(width / 36));
    ctx.font = `700 ${fontSize}px Cairo, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const stepX = Math.max(220, width * 0.42);
    const stepY = Math.max(92, height * 0.24);
    for (let y = -height; y <= height; y += stepY) {
      for (let x = -width; x <= width; x += stepX) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.fillText(`${label}`, x + 1, y + 1);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
        ctx.fillText(`${label}`, x, y);

        ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
        ctx.fillText(stamp, x + 1, y + fontSize * 1.2 + 1);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.24)';
        ctx.fillText(stamp, x, y + fontSize * 1.2);
      }
    }
    ctx.restore();
  }

  async function renderProtectedCanvas(canvas, src, coverMode = true) {
    if (!canvas) return;
    try {
      const img = await loadImageForCanvas(src);
      const targetW = coverMode ? 720 : Math.min(1280, img.naturalWidth || 960);
      const targetH = coverMode
        ? 540
        : Math.round(targetW * ((img.naturalHeight || 720) / (img.naturalWidth || 960)));

      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#05070a';
      ctx.fillRect(0, 0, targetW, targetH);

      if (coverMode) {
        const scale = Math.max(targetW / img.naturalWidth, targetH / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
      } else {
        ctx.drawImage(img, 0, 0, targetW, targetH);
      }

      drawBakedWatermark(ctx, targetW, targetH);
    } catch (_) {
      const ctx = canvas.getContext('2d');
      canvas.width = 640;
      canvas.height = 480;
      ctx.fillStyle = '#0a0e14';
      ctx.fillRect(0, 0, 640, 480);
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 20px Cairo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('تعذر تحميل الصورة', 320, 240);
    }
  }

  // ==========================================================================
  // Hardened Security & Anti-Capture System (v3)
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

  function isProtectionActiveNow() {
    const shell = document.getElementById('app-shell');
    return shell && !shell.classList.contains('hidden') && currentView === 'gallery';
  }

  function engageShield(reasonText, minHoldMs = 0) {
    if (!isProtectionActiveNow()) return;
    document.body.classList.add('shield-locked');
    document.getElementById('shield-reason').textContent = reasonText;
    document.getElementById('security-shield').classList.remove('hidden');

    // Immediately hide any revealed photo curtains
    document.querySelectorAll('.revealed').forEach(el => el.classList.remove('revealed'));

    const resumeBtn = document.getElementById('shield-resume-btn');
    if (minHoldMs > 0) {
      resumeBtn.disabled = true;
      if (shieldLockTimer) clearTimeout(shieldLockTimer);
      shieldLockTimer = setTimeout(() => {
        resumeBtn.disabled = false;
      }, minHoldMs);
    } else {
      resumeBtn.disabled = false;
    }
  }

  function releaseShield() {
    document.body.classList.remove('shield-locked');
    document.getElementById('security-shield').classList.add('hidden');
  }

  function applyProtectionClasses() {
    const active = isProtectionActiveNow();
    document.body.classList.toggle('protection-active', active);
    document.body.classList.toggle('strict-mode-off', !state.settings.strictCurtain);
  }

  function poisonClipboard() {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText('ممنوع التقاط أو نسخ محتوى موقع تغفيلات');
      }
    } catch (_) {}
  }

  function bindProtectionListeners() {
    document.getElementById('shield-resume-btn').addEventListener('click', releaseShield);

    // Block getDisplayMedia (tab/screen capture API hijack)
    if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) {
      const origGetDisplay = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getDisplayMedia = (...args) => {
        if (isProtectionActiveNow()) {
          logSecurityEvent('محاولة تسجيل/مشاركة الشاشة عبر المتصفح (getDisplayMedia)');
          engageShield('تم حظر محاولة تسجيل الشاشة.', 3500);
          return Promise.reject(new DOMException('Screen capture disabled on تغفيلات', 'NotAllowedError'));
        }
        return origGetDisplay(...args);
      };
    }

    // Block right-click
    document.addEventListener('contextmenu', e => {
      if (isProtectionActiveNow() && state.settings.blockShortcuts) {
        e.preventDefault();
        logSecurityEvent('محاولة الضغط بكليك يمين');
        showToast('⚠️ غير مسموح بحفظ أو نسخ الصور في تغفيلات', 'warning');
      }
    });

    // Block drag
    document.addEventListener('dragstart', e => {
      if (isProtectionActiveNow()) e.preventDefault();
    });

    // Block copy/cut
    ['copy', 'cut'].forEach(evt => {
      document.addEventListener(evt, e => {
        if (isProtectionActiveNow() && state.settings.blockShortcuts) {
          e.preventDefault();
          poisonClipboard();
          logSecurityEvent('محاولة نسخ المحتوى');
        }
      });
    });

    // Keyboard interception (both keydown & keyup for PrintScreen!)
    const handleKeyGuard = e => {
      if (!isProtectionActiveNow() || !state.settings.blockShortcuts) return;
      const key = (e.key || '').toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      const isPrintScreen = e.key === 'PrintScreen' || e.code === 'PrintScreen';
      const isDevTools =
        e.key === 'F12' || (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c'].includes(key));
      const isWinSnip = ctrlOrMeta && e.shiftKey && key === 's';
      const isSaveOrPrint = ctrlOrMeta && ['s', 'p', 'u'].includes(key);
      const isMacShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(key);

      if (isPrintScreen || isDevTools || isWinSnip || isSaveOrPrint || isMacShot) {
        e.preventDefault();
        e.stopPropagation();
        poisonClipboard();
        const reason = isPrintScreen || isMacShot || isWinSnip
          ? 'تم رصد محاولة التقاط لقطة شاشة (Screenshot)'
          : isDevTools
            ? 'تم رصد محاولة فتح أدوات المطور'
            : 'تم رصد محاولة حفظ أو طباعة الصفحة';
        logSecurityEvent(reason);
        engageShield(reason + ' — تم تعتيم المحتوى فوراً.', 3000);
      }
    };
    document.addEventListener('keydown', handleKeyGuard, true);
    document.addEventListener('keyup', handleKeyGuard, true);

    // Aggressive multi-trigger shield (like banking/payment pages)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && isProtectionActiveNow() && state.settings.blurShield) {
        logSecurityEvent('مغادرة التبويب أو تصغير المتصفح');
        engageShield('تم إخفاء الصور لحمايتها من التصوير عند مغادرة الصفحة.');
      }
    });

    window.addEventListener('blur', () => {
      if (isProtectionActiveNow() && state.settings.blurShield) {
        engageShield('تم فقدان التركيز — تم تفعيل درع التعتيم الفوري.');
      }
    });

    window.addEventListener('pagehide', () => {
      if (isProtectionActiveNow() && state.settings.blurShield) {
        engageShield('تم تفعيل درع الحماية.');
      }
    });

    // Cursor leaving viewport (PC Snipping Tool / screen recorder trigger)
    document.documentElement.addEventListener('mouseleave', () => {
      if (isProtectionActiveNow() && state.settings.blurShield && state.settings.strictCurtain) {
        engageShield('تم تعتيم الصور لأن المؤشر غادر نافذة العرض.');
      }
    });

    // 3-finger screenshot gesture detection on mobile
    document.addEventListener('touchstart', e => {
      if (isProtectionActiveNow() && state.settings.blurShield && e.touches && e.touches.length >= 3) {
        logSecurityEvent('رصد إيماءة 3 أصابع (تصوير شاشة موبايل)');
        engageShield('تم رصد إيماءة تصوير شاشة — تم تعتيم الصور.', 3500);
      }
    }, { passive: true });

    // Before print clear
    window.addEventListener('beforeprint', () => {
      if (isProtectionActiveNow()) {
        logSecurityEvent('محاولة طباعة الصفحة / حفظ PDF');
        engageShield('غير مسموح بطباعة صور تغفيلات.', 3000);
      }
    });

    // Sudden viewport resize (DevTools docked or floating recorder)
    let lastW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (isProtectionActiveNow() && state.settings.blurShield && state.settings.strictCurtain) {
        const diffW = Math.abs(window.innerWidth - lastW);
        if (diffW > 180) {
          engageShield('تم رصد تغيير مفاجئ في حجم النافذة (ربما أدوات المطور).');
        }
      }
      lastW = window.innerWidth;
    });

    // Lightbox keyboard nav
    document.addEventListener('keydown', e => {
      if (document.getElementById('lightbox-modal').classList.contains('hidden')) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft') navigateLightbox(1);
      if (e.key === 'ArrowRight') navigateLightbox(-1);
    });

    // Lightbox hold-to-reveal curtain
    const lbStage = document.getElementById('lightbox-stage');
    const revealLb = () => lbStage.classList.add('revealed');
    const hideLb = () => lbStage.classList.remove('revealed');
    lbStage.addEventListener('pointerdown', revealLb);
    lbStage.addEventListener('pointerup', hideLb);
    lbStage.addEventListener('pointerleave', hideLb);
    lbStage.addEventListener('pointercancel', hideLb);
    lbStage.addEventListener('mouseenter', e => { if (e.pointerType === 'mouse') revealLb(); });
    lbStage.addEventListener('mouseleave', hideLb);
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
    let unlocked = false;
    try {
      unlocked = sessionStorage.getItem(SESSION_UNLOCK_KEY) === '1';
    } catch (_) {}

    if (!unlocked && !isOwnerSession()) {
      showOnlyScreen('gate-screen');
      return;
    }

    const user = getCurrentUser();
    if (!user) {
      showOnlyScreen('auth-screen');
      setupRealGoogleSignIn();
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

    // Admin UI is strictly hidden unless user is verified Admin/Owner
    const isAdmin = user.role === 'admin';
    document.getElementById('header-role-tag').classList.toggle('hidden', !isAdmin);
    document.getElementById('tab-admin-btn').classList.toggle('hidden', !isAdmin);
    document.getElementById('quick-add-photo-btn').classList.toggle('hidden', !isAdmin);
  }

  function setView(view) {
    const user = getCurrentUser();
    if (view === 'admin' && (!user || user.role !== 'admin')) {
      view = 'gallery';
    }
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
  // 2) Real Google Identity Services (Device Google Account Sign-In)
  // ==========================================================================
  function setupRealGoogleSignIn() {
    const container = document.getElementById('real-gis-container');
    const fallbackBtn = document.getElementById('google-signin-fallback-btn');
    const noticeBox = document.getElementById('oauth-not-configured-box');
    const clientId = (state.settings.googleClientId || DEFAULT_GOOGLE_CLIENT_ID || '').trim();

    container.innerHTML = '';

    if (!clientId) {
      fallbackBtn.classList.add('hidden');
      noticeBox.classList.remove('hidden');
      return;
    }

    noticeBox.classList.add('hidden');
    fallbackBtn.classList.add('hidden');

    if (!document.getElementById('gis-script')) {
      const s = document.createElement('script');
      s.id = 'gis-script';
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => initGoogleGis(clientId, container);
      s.onerror = () => {
        fallbackBtn.classList.remove('hidden');
        fallbackBtn.onclick = () => showToast('تعذر تحميل خدمة Google — تحقق من الاتصال بالإنترنت', 'danger');
      };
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
            signInWithGooglePayload({
              email: payload.email,
              name: payload.name || payload.email.split('@')[0],
              picture: payload.picture || ''
            });
          } else {
            showToast('تعذر قراءة بيانات حساب Google', 'danger');
          }
        },
        auto_select: false
      });

      window.google.accounts.id.renderButton(container, {
        theme: 'filled_black',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        locale: 'ar',
        width: 300
      });
    } catch (_) {
      showToast('تأكد من صحة Google Client ID وإضافة رابط الموقع في Google Cloud', 'danger');
    }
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

  function signInWithGooglePayload({ email, name }) {
    const normalized = email.trim().toLowerCase();
    let existing = state.users.find(u => u.email.toLowerCase() === normalized);
    if (!existing) {
      existing = {
        email: normalized,
        name: name.trim(),
        role: isAdminEmail(normalized) ? 'admin' : 'user',
        color: randomColor(normalized),
        ban: null
      };
      state.users.push(existing);
    } else {
      existing.name = name.trim() || existing.name;
      existing.role = isAdminEmail(normalized) ? 'admin' : 'user';
    }
    saveState();

    try {
      sessionStorage.removeItem(SESSION_OWNER_KEY);
      sessionStorage.setItem(SESSION_USER_KEY, existing.email);
    } catch (_) {}

    showToast(`أهلاً بك، ${existing.name}`, 'success');
    routeApp();
  }

  // Hidden Owner-Only access (never displayed in UI for regular users)
  function bindOwnerSecretTrigger() {
    const openOwnerModal = () => {
      document.getElementById('owner-secret-input').value = '';
      document.getElementById('owner-auth-modal').classList.remove('hidden');
    };

    if (window.location.hash === '#admin') {
      openOwnerModal();
    }
    window.addEventListener('hashchange', () => {
      if (window.location.hash === '#admin') openOwnerModal();
    });

    // Secret 5 taps on gate title / auth thumb
    ['gate-card', 'auth-screen'].forEach(id => {
      const target = document.getElementById(id);
      if (!target) return;
      target.addEventListener('click', e => {
        if (e.target.closest('button, input, form, a')) return;
        if (e.target.tagName === 'H1' || e.target.tagName === 'IMG') {
          logoTapCount += 1;
          clearTimeout(logoTapResetTimer);
          logoTapResetTimer = setTimeout(() => { logoTapCount = 0; }, 2000);
          if (logoTapCount >= 5) {
            logoTapCount = 0;
            openOwnerModal();
          }
        }
      });
    });

    document.getElementById('close-owner-modal').addEventListener('click', () => {
      document.getElementById('owner-auth-modal').classList.add('hidden');
    });

    document.getElementById('owner-auth-form').addEventListener('submit', e => {
      e.preventDefault();
      const val = document.getElementById('owner-secret-input').value.trim();
      if (val === OWNER_SECRET_CODE) {
        try {
          sessionStorage.setItem(SESSION_UNLOCK_KEY, '1');
          sessionStorage.setItem(SESSION_OWNER_KEY, '1');
        } catch (_) {}
        document.getElementById('owner-auth-modal').classList.add('hidden');
        if (window.location.hash === '#admin') {
          history.replaceState(null, '', window.location.pathname);
        }
        currentView = 'admin';
        showToast('تم تفعيل جلسة المالك', 'success');
        routeApp();
      } else {
        showToast('رمز المالك غير صحيح', 'danger');
      }
    });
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
  // 4) Protected Canvas Gallery & Lightbox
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
        </div>
      `;
      return;
    }

    grid.innerHTML = list
      .map(
        (ph, idx) => `
        <article class="photo-card" data-idx="${idx}">
          <div class="protected-media" data-media-idx="${idx}">
            <canvas class="protected-canvas" id="gallery-canvas-${idx}"></canvas>
            <div class="privacy-curtain">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              <span>اضغط مطوّلاً أو مرّر للعرض</span>
            </div>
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

    list.forEach((ph, idx) => {
      const canvas = document.getElementById(`gallery-canvas-${idx}`);
      renderProtectedCanvas(canvas, ph.src, true);
    });

    grid.querySelectorAll('.photo-card').forEach(card => {
      const idx = Number(card.getAttribute('data-idx'));
      const media = card.querySelector('.protected-media');

      const reveal = () => media.classList.add('revealed');
      const hide = () => media.classList.remove('revealed');

      media.addEventListener('pointerdown', reveal);
      media.addEventListener('pointerup', hide);
      media.addEventListener('pointerleave', hide);
      media.addEventListener('pointercancel', hide);
      media.addEventListener('mouseenter', e => { if (e.pointerType === 'mouse') reveal(); });
      media.addEventListener('mouseleave', hide);

      card.addEventListener('click', () => openLightbox(idx));
    });
  }

  function openLightbox(idx) {
    const list = getFilteredPhotos();
    if (!list[idx]) return;
    lightboxIndex = idx;
    const ph = list[idx];
    document.getElementById('lightbox-title').textContent = ph.title;
    document.getElementById('lightbox-desc').textContent = ph.description || '';
    document.getElementById('lightbox-category').textContent = ph.category;
    document.getElementById('lightbox-stage').classList.remove('revealed');
    renderProtectedCanvas(document.getElementById('lightbox-canvas'), ph.src, false);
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
  // 5) Admin Dashboard (Strictly Owner / Admin Email Only)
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
    if (!state.users.length) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding:24px;">لم يسجل أي مستخدم دخوله بحساب Google بعد.</td></tr>';
      return;
    }

    tbody.innerHTML = state.users
      .map(u => {
        const isAdmin = isAdminEmail(u.email);
        const banned = isUserBanned(u);
        const banDetail = banned
          ? `
            <div style="font-weight:700; color:#fecdd3; font-size:0.84rem;">${escapeHtml(u.ban.reason)}</div>
            <div class="ban-detail-sub">${u.ban.expiresAt === null ? 'حظر دائم' : 'متبقي: ' + formatRemaining(u.ban.expiresAt - Date.now())}</div>
          `
          : '<span style="color:var(--text-muted);">—</span>';

        const actionBtn = isAdmin
          ? '<span style="font-size:0.8rem; color:var(--text-muted);">مدير</span>'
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
            <td>${isAdmin ? '<span class="role-tag">مدير</span>' : 'عضو'}</td>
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
    document.getElementById('setting-strict-curtain').checked = !!state.settings.strictCurtain;
    document.getElementById('setting-site-password').value = state.settings.sitePassword;
    document.getElementById('setting-google-client-id').value = state.settings.googleClientId || '';
    document.getElementById('setting-admin-emails').value = (state.settings.adminEmails || []).join(', ');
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
    bindOwnerSecretTrigger();
    bindProtectionListeners();
    bindUploadControls();

    // Auth screen
    document.getElementById('relock-from-auth').addEventListener('click', () => {
      try {
        sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      } catch (_) {}
      routeApp();
    });

    // Ban screen
    document.getElementById('ban-logout-btn').addEventListener('click', () => {
      try {
        sessionStorage.removeItem(SESSION_USER_KEY);
        sessionStorage.removeItem(SESSION_OWNER_KEY);
      } catch (_) {}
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
      try {
        sessionStorage.removeItem(SESSION_UNLOCK_KEY);
      } catch (_) {}
      routeApp();
    });
    document.getElementById('logout-btn').addEventListener('click', () => {
      try {
        sessionStorage.removeItem(SESSION_USER_KEY);
        sessionStorage.removeItem(SESSION_OWNER_KEY);
      } catch (_) {}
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
      showToast('تم تحديث درع الحماية', 'success');
    });
    document.getElementById('setting-watermark').addEventListener('change', e => {
      state.settings.watermarkEnabled = e.target.checked;
      saveState();
      showToast('تم تحديث العلامة المائية', 'success');
    });
    document.getElementById('setting-shortcuts').addEventListener('change', e => {
      state.settings.blockShortcuts = e.target.checked;
      saveState();
      showToast('تم تحديث حظر الاختصارات', 'success');
    });
    document.getElementById('setting-strict-curtain').addEventListener('change', e => {
      state.settings.strictCurtain = e.target.checked;
      saveState();
      applyProtectionClasses();
      showToast('تم تحديث وضع الأمان القصوى', 'success');
    });
    document.getElementById('save-password-btn').addEventListener('click', () => {
      const val = normalizeDigits(document.getElementById('setting-site-password').value);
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
    document.getElementById('save-admins-btn').addEventListener('click', () => {
      const raw = document.getElementById('setting-admin-emails').value;
      const list = raw
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean);
      if (!list.length) return showToast('أدخل بريداً إلكترونياً واحداً على الأقل للمدير', 'warning');
      state.settings.adminEmails = list;
      saveState();
      showToast('تم تحديث بريد المدير بنجاح', 'success');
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
