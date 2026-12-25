import { getMe, login as apiLogin, logout as apiLogout } from './api-client.js';

const els = {
  themeToggle: document.getElementById('themeToggle'),
  activeSessionBox: document.getElementById('activeSessionBox'),
  loginForm: document.getElementById('loginForm'),
  lUsername: document.getElementById('lUsername'),
  lPassword: document.getElementById('lPassword'),
  fillAdminBtn: document.getElementById('fillAdminBtn'),
  fillEditorBtn: document.getElementById('fillEditorBtn'),
  loginError: document.getElementById('loginError'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),
};

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('ued-theme', theme);
  els.themeToggle.textContent = theme === 'dark' ? '☀️ Sáng' : '🌙 Tối';
}

function redirectByRole(user) {
  if (user?.role === 'ADMIN') {
    window.location.replace('/admin');
  } else {
    window.location.replace('/editor');
  }
}

async function handleSubmit(e) {
  e.preventDefault();
  els.loginError.classList.add('hidden');
  els.loginSubmitBtn.disabled = true;

  try {
    const r = await apiLogin(els.lUsername.value.trim(), els.lPassword.value);
    if (!r.ok) {
      els.loginError.textContent = r.data.error || 'Sai tên đăng nhập hoặc mật khẩu.';
      els.loginError.classList.remove('hidden');
      return;
    }
    redirectByRole(r.data.user);
  } finally {
    els.loginSubmitBtn.disabled = false;
  }
}

async function init() {
  applyTheme(localStorage.getItem('ued-theme') || 'light');
  els.themeToggle.addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });
  els.fillAdminBtn.addEventListener('click', () => {
    els.lUsername.value = 'admin';
    els.lPassword.value = 'admin123';
    els.loginError.classList.add('hidden');
  });
  els.fillEditorBtn.addEventListener('click', () => {
    els.lUsername.value = 'editor';
    els.lPassword.value = 'editor123';
    els.loginError.classList.add('hidden');
  });
  els.loginForm.addEventListener('submit', handleSubmit);

  const existingUser = await getMe();
  if (existingUser) {
    const targetUrl = existingUser.role === 'ADMIN' ? '/admin' : '/editor';
    const roleLabel = existingUser.role === 'ADMIN' ? 'Admin' : 'Cộng tác';
    els.activeSessionBox.innerHTML = `
      <div>
        Bạn đang đăng nhập <strong>${roleLabel}</strong> (<code>${existingUser.username}</code>).
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a class="btn btn-primary-solid btn-sm" href="${targetUrl}">Vào ${targetUrl}</a>
        <button id="logoutCurrentBtn" class="btn btn-ghost btn-sm" type="button">Đăng xuất</button>
      </div>`;
    els.activeSessionBox.classList.remove('hidden');
    document.getElementById('logoutCurrentBtn')?.addEventListener('click', async () => {
      await apiLogout();
      els.activeSessionBox.classList.add('hidden');
      els.lUsername.focus();
    });
  }
}

init();
