import { getMe, login as apiLogin } from './api-client.js';

const els = {
  themeToggle: document.getElementById('themeToggle'),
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
    redirectByRole(existingUser);
  }
}

init();
