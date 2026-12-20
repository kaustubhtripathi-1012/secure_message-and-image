/**
 * SecureVault — auth.js
 * Login, email-OTP registration, password reset, and session management.
 * Session token is stored in memory only (never written to localStorage
 * or cookies from JavaScript) to reduce XSS-based token theft surface.
 */

'use strict';

const AuthModule = (() => {

  /* ── State ──────────────────────────────────────────────────────────────── */
  let _token    = null;
  let _username = null;
  let _userId   = null;
  const _cooldownTimers = {};

  /* ── Getters ────────────────────────────────────────────────────────────── */
  const getToken    = () => _token;
  const getUsername = () => _username;
  const getUserId   = () => _userId;
  const isLoggedIn  = () => !!_token;

  const authHeader = () => ({ Authorization: `Bearer ${_token}` });

  async function _parseJsonResponse(res) {
    const text = await res.text();
    try {
      return text ? JSON.parse(text) : {};
    } catch (_) {
      throw new Error(
        res.status === 404 || res.status === 405
          ? `Server endpoint not found (${res.status}). Restart python run.py to load the latest backend.`
          : `Unexpected server response (${res.status})`
      );
    }
  }

  /* ── Helpers ────────────────────────────────────────────────────────────── */
  function _setSession(token, username, userId) {
    _token    = token;
    _username = username;
    _userId   = userId;
  }

  function _clearSession() {
    _token    = null;
    _username = null;
    _userId   = null;
  }

  function _startCooldown(btn, key, seconds = 30) {
    if (!btn) return;
    if (_cooldownTimers[key]) clearInterval(_cooldownTimers[key]);
    let rem = seconds;
    btn.disabled = true;
    btn.textContent = `Resend (${rem}s)`;
    _cooldownTimers[key] = setInterval(() => {
      rem -= 1;
      if (rem <= 0) {
        clearInterval(_cooldownTimers[key]);
        delete _cooldownTimers[key];
        btn.disabled = false;
        btn.textContent = 'Send OTP';
      } else {
        btn.textContent = `Resend (${rem}s)`;
      }
    }, 1000);
  }

  /* ── OTP APIs ───────────────────────────────────────────────────────────── */
  async function sendOtp(email, purpose, username = '') {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Email address is required');
    if (purpose === 'reset' && !username.trim()) {
      throw new Error('Username is required for password reset');
    }

    const res = await fetch('/api/auth/send-otp', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        email: cleanEmail,
        purpose,
        username: username.trim().toLowerCase(),
      }),
    });
    const data = await _parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Failed to send OTP');
    return data;
  }

  async function verifyOtp(email, otp, purpose) {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();
    if (!cleanEmail) throw new Error('Email address is required');
    if (!/^\d{6}$/.test(cleanOtp)) throw new Error('Enter the 6-digit OTP');

    const res = await fetch('/api/auth/verify-otp', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ email: cleanEmail, otp: cleanOtp, purpose }),
    });
    const data = await _parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'OTP verification failed');
    return data;
  }

  /* ── Register ───────────────────────────────────────────────────────────── */
  async function register(username, email, otp, password, confirmPassword) {
    if (!username.trim()) throw new Error('Username is required');
    if (!email.trim()) throw new Error('Email address is required');
    if (!/^\d{6}$/.test(otp.trim())) throw new Error('Enter the 6-digit email OTP');
    if (password.length < 8) throw new Error('Password must be at least 8 characters');
    if (password !== confirmPassword) throw new Error('Passwords do not match');

    const res = await fetch('/api/auth/register', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        username: username.trim(),
        email:    email.trim().toLowerCase(),
        otp:      otp.trim(),
        password,
      }),
    });
    const data = await _parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Registration failed');
    return data;
  }

  /* ── Reset Password ─────────────────────────────────────────────────────── */
  async function resetPassword(username, email, otp, newPassword, confirmPassword) {
    if (!username.trim()) throw new Error('Username is required');
    if (!email.trim()) throw new Error('Registered email is required');
    if (!/^\d{6}$/.test(otp.trim())) throw new Error('Enter the 6-digit email OTP');
    if (newPassword.length < 8) throw new Error('New password must be at least 8 characters');
    if (newPassword !== confirmPassword) throw new Error('Passwords do not match');

    const res = await fetch('/api/auth/forgot-password/reset', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        username:     username.trim(),
        email:        email.trim().toLowerCase(),
        otp:          otp.trim(),
        new_password: newPassword,
      }),
    });
    const data = await _parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Password reset failed');
    return data;
  }

  /* ── Login ──────────────────────────────────────────────────────────────── */
  async function login(username, password) {
    if (!username.trim()) throw new Error('Username is required');
    if (!password) throw new Error('Password is required');

    const res = await fetch('/api/auth/login', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ username: username.trim(), password }),
    });
    const data = await _parseJsonResponse(res);
    if (!res.ok) throw new Error(data.error || 'Login failed');

    _setSession(data.token, data.username, data.user_id);
    return data;
  }

  /* ── Logout ─────────────────────────────────────────────────────────────── */
  async function logout() {
    if (!_token) return;
    try {
      await fetch('/api/auth/logout', {
        method:  'POST',
        headers: authHeader(),
      });
    } catch (_) { /* best-effort */ }
    _clearSession();
  }

  /* ── Fetch users (for recipient dropdown) ───────────────────────────────── */
  async function fetchUsers(acceptedOnly = false) {
    const url = acceptedOnly ? '/api/users?accepted_only=1' : '/api/users';
    const res = await fetch(url, { headers: authHeader() });
    if (!res.ok) return [];
    return res.json();
  }

  /* ── Auth View Switcher ─────────────────────────────────────────────────── */
  function _switchAuthPanel(mode) {
    document.querySelectorAll('.auth-tab').forEach(b => {
      const isMatch = b.dataset.form === mode;
      b.classList.toggle('active', isMatch);
      b.setAttribute('aria-selected', String(isMatch));
    });

    document.getElementById('login-form').classList.toggle('hidden', mode !== 'login');
    document.getElementById('register-form').classList.toggle('hidden', mode !== 'register');
    document.getElementById('forgot-form').classList.toggle('hidden', mode !== 'forgot');
    _clearErrors();
  }

  function _setOtpStatus(statusEl, text, type) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.className = `otp-status ${type}`;
  }

  function _showOtpHint(hintEl, data, email) {
    if (!hintEl) return;
    hintEl.classList.remove('hidden');
    if (data.demo_mode && data.dev_otp) {
      hintEl.innerHTML = `📩 OTP generated for <strong>${escHtml(email)}</strong> · Demo Code: <code>${escHtml(data.dev_otp)}</code>`;
    } else {
      hintEl.innerHTML = `📩 Verification OTP sent to <strong>${escHtml(email)}</strong>. Please check your inbox (valid for 10 minutes).`;
    }
  }

  /* ── UI Bindings ────────────────────────────────────────────────────────── */
  function bindUI(onLoginSuccess, onLogout) {
    /* Toggle password visibility */
    document.addEventListener('click', e => {
      const btn = e.target.closest('.pw-toggle');
      if (!btn) return;
      const targetId = btn.dataset.target;
      const input    = document.getElementById(targetId);
      if (!input) return;
      input.type = input.type === 'password' ? 'text' : 'password';
      btn.textContent = input.type === 'password' ? '👁' : '🙈';
    });

    /* Auth tabs */
    document.querySelectorAll('.auth-tab').forEach(btn => {
      btn.addEventListener('click', () => _switchAuthPanel(btn.dataset.form));
    });

    /* Forgot password & Back to login links */
    const forgotLink = document.getElementById('forgot-pw-link');
    if (forgotLink) {
      forgotLink.addEventListener('click', () => {
        const loginUser = document.getElementById('login-username').value.trim();
        if (loginUser) document.getElementById('forgot-username').value = loginUser;
        _switchAuthPanel('forgot');
      });
    }

    const backToLogin = document.getElementById('back-to-login-btn');
    if (backToLogin) {
      backToLogin.addEventListener('click', () => _switchAuthPanel('login'));
    }

    /* Register: Send OTP */
    const regSendOtpBtn = document.getElementById('reg-send-otp-btn');
    if (regSendOtpBtn) {
      regSendOtpBtn.addEventListener('click', async () => {
        _clearErrors();
        const email = document.getElementById('reg-email').value;
        const statusEl = document.getElementById('reg-otp-status');
        const hintEl = document.getElementById('reg-otp-hint');
        regSendOtpBtn.disabled = true;
        regSendOtpBtn.textContent = 'Sending…';
        try {
          const data = await sendOtp(email, 'register');
          _setOtpStatus(statusEl, 'OTP Sent', 'pending');
          _showOtpHint(hintEl, data, email.trim().toLowerCase());
          AppToast.show('OTP sent to your email', 'info', '📧 Verification');
          _startCooldown(regSendOtpBtn, 'register', 30);
        } catch (err) {
          regSendOtpBtn.disabled = false;
          regSendOtpBtn.textContent = 'Send OTP';
          _showError('register-error', err.message);
        }
      });
    }

    /* Register: Verify OTP button */
    const regVerifyOtpBtn = document.getElementById('reg-verify-otp-btn');
    if (regVerifyOtpBtn) {
      regVerifyOtpBtn.addEventListener('click', async () => {
        _clearErrors();
        const email = document.getElementById('reg-email').value;
        const otp = document.getElementById('reg-otp').value;
        const statusEl = document.getElementById('reg-otp-status');
        regVerifyOtpBtn.disabled = true;
        regVerifyOtpBtn.textContent = 'Checking…';
        try {
          await verifyOtp(email, otp, 'register');
          _setOtpStatus(statusEl, '✅ Verified', 'verified');
          AppToast.show('Email OTP verified!', 'success');
        } catch (err) {
          _setOtpStatus(statusEl, 'Invalid', 'error');
          _showError('register-error', err.message);
        } finally {
          regVerifyOtpBtn.disabled = false;
          regVerifyOtpBtn.textContent = 'Verify OTP';
        }
      });
    }

    /* Forgot Password: Send OTP */
    const forgotSendOtpBtn = document.getElementById('forgot-send-otp-btn');
    if (forgotSendOtpBtn) {
      forgotSendOtpBtn.addEventListener('click', async () => {
        _clearErrors();
        const username = document.getElementById('forgot-username').value;
        const email = document.getElementById('forgot-email').value;
        const statusEl = document.getElementById('forgot-otp-status');
        const hintEl = document.getElementById('forgot-otp-hint');
        forgotSendOtpBtn.disabled = true;
        forgotSendOtpBtn.textContent = 'Sending…';
        try {
          const data = await sendOtp(email, 'reset', username);
          _setOtpStatus(statusEl, 'OTP Sent', 'pending');
          _showOtpHint(hintEl, data, email.trim().toLowerCase());
          AppToast.show('Reset OTP sent to your registered email', 'info', '📧 Reset OTP');
          _startCooldown(forgotSendOtpBtn, 'reset', 30);
        } catch (err) {
          forgotSendOtpBtn.disabled = false;
          forgotSendOtpBtn.textContent = 'Send OTP';
          _showError('forgot-error', err.message);
        }
      });
    }

    /* Login form */
    document.getElementById('login-form').addEventListener('submit', async e => {
      e.preventDefault();
      _clearErrors();
      const username = document.getElementById('login-username').value;
      const password = document.getElementById('login-password').value;
      const btn      = document.getElementById('login-btn');

      btn.disabled    = true;
      btn.textContent = '⏳ Logging in…';
      try {
        await login(username, password);
        onLoginSuccess?.(_username, _userId);
      } catch (err) {
        _showError('login-error', err.message);
      } finally {
        btn.disabled    = false;
        btn.innerHTML   = '<span aria-hidden="true">🔑</span> Login Securely';
      }
    });

    /* Register form */
    document.getElementById('register-form').addEventListener('submit', async e => {
      e.preventDefault();
      _clearErrors();
      const username = document.getElementById('reg-username').value;
      const email    = document.getElementById('reg-email').value;
      const otp      = document.getElementById('reg-otp').value;
      const password = document.getElementById('reg-password').value;
      const confirm  = document.getElementById('reg-confirm').value;
      const btn      = document.getElementById('register-btn');

      btn.disabled    = true;
      btn.textContent = '⏳ Creating account…';
      try {
        await register(username, email, otp, password, confirm);
        AppToast.show('Account created & email verified! Please log in.', 'success');
        _switchAuthPanel('login');
        document.getElementById('login-username').value = username;
      } catch (err) {
        _showError('register-error', err.message);
      } finally {
        btn.disabled  = false;
        btn.innerHTML = '<span aria-hidden="true">✨</span> Create Account';
      }
    });

    /* Forgot Password form */
    const forgotForm = document.getElementById('forgot-form');
    if (forgotForm) {
      forgotForm.addEventListener('submit', async e => {
        e.preventDefault();
        _clearErrors();
        const username = document.getElementById('forgot-username').value;
        const email    = document.getElementById('forgot-email').value;
        const otp      = document.getElementById('forgot-otp').value;
        const newPw    = document.getElementById('forgot-new-password').value;
        const confPw   = document.getElementById('forgot-confirm-password').value;
        const btn      = document.getElementById('forgot-reset-btn');

        btn.disabled    = true;
        btn.textContent = '⏳ Resetting password…';
        try {
          await resetPassword(username, email, otp, newPw, confPw);
          AppToast.show('Password updated! You can now log in.', 'success', '🔄 Password Reset');
          forgotForm.reset();
          const statusEl = document.getElementById('forgot-otp-status');
          if (statusEl) statusEl.className = 'otp-status hidden';
          const hintEl = document.getElementById('forgot-otp-hint');
          if (hintEl) hintEl.classList.add('hidden');
          _switchAuthPanel('login');
          document.getElementById('login-username').value = username;
        } catch (err) {
          _showError('forgot-error', err.message);
        } finally {
          btn.disabled  = false;
          btn.innerHTML = '<span aria-hidden="true">🔄</span> Reset Password';
        }
      });
    }

    /* Logout */
    document.getElementById('logout-btn').addEventListener('click', async () => {
      await logout();
      onLogout?.();
    });
  }

  function _showError(id, msg) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
  }
  function _clearErrors() {
    ['login-error', 'register-error', 'forgot-error'].forEach(id => {
      const el = document.getElementById(id);
      if (el) { el.textContent = ''; el.hidden = true; }
    });
  }

  return {
    sendOtp,
    verifyOtp,
    register,
    resetPassword,
    login,
    logout,
    fetchUsers,
    isLoggedIn,
    getToken,
    getUsername,
    getUserId,
    authHeader,
    bindUI,
  };

})();
