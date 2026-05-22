// Auth guard
const VALID_USERS = [
  { email: 'admin@example.com', password: 'password123', name: 'Admin User' },
  { email: 'user@test.com', password: 'test1234', name: 'Test User' },
];

function getSession() {
  const s = sessionStorage.getItem('session');
  return s ? JSON.parse(s) : null;
}

function requireAuth() {
  if (!getSession()) {
    window.location.href = 'login.html';
    return false;
  }
  return true;
}

// Sample tasks
const SAMPLE_TASKS = [
  {
    id: '1',
    title: 'プロジェクト計画書の作成',
    description: '第2四半期のプロジェクト計画書を作成し、チームに共有する',
    priority: 'high',
    status: 'pending',
    dueDate: '2026-06-01',
    createdAt: '2026-05-15',
  },
  {
    id: '2',
    title: 'デザインレビュー',
    description: '新しいダッシュボードのUI/UXデザインをレビューしてフィードバックを提供',
    priority: 'medium',
    status: 'completed',
    dueDate: '2026-05-20',
    createdAt: '2026-05-10',
  },
  {
    id: '3',
    title: 'バグ修正: ログインページ',
    description: 'モバイルデバイスでログインフォームが正しく表示されない問題を修正',
    priority: 'high',
    status: 'pending',
    dueDate: '2026-05-25',
    createdAt: '2026-05-18',
  },
  {
    id: '4',
    title: 'ドキュメント更新',
    description: 'APIドキュメントを最新バージョンに更新する',
    priority: 'low',
    status: 'pending',
    dueDate: '2026-06-10',
    createdAt: '2026-05-20',
  },
  {
    id: '5',
    title: 'チームミーティングの準備',
    description: '週次ミーティングのアジェンダを作成し、参加者に事前共有',
    priority: 'medium',
    status: 'completed',
    dueDate: '2026-05-22',
    createdAt: '2026-05-21',
  },
];

function getTasks() {
  const raw = localStorage.getItem('tasks');
  if (!raw) {
    localStorage.setItem('tasks', JSON.stringify(SAMPLE_TASKS));
    return SAMPLE_TASKS;
  }
  return JSON.parse(raw);
}

function saveTasks(tasks) {
  localStorage.setItem('tasks', JSON.stringify(tasks));
}

function showToast(msg) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

// ---- Login page ----
function initLogin() {
  if (getSession()) { window.location.href = 'tasks.html'; return; }

  document.getElementById('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const user = VALID_USERS.find(u => u.email === email && u.password === password);
    const errEl = document.getElementById('error-msg');

    if (user) {
      sessionStorage.setItem('session', JSON.stringify({ name: user.name, email: user.email }));
      window.location.href = 'tasks.html';
    } else {
      errEl.textContent = 'メールアドレスまたはパスワードが正しくありません';
      errEl.style.display = 'block';
    }
  });
}

// ---- Nav setup ----
function initNav() {
  const session = getSession();
  if (!session) return;
  const userEl = document.getElementById('nav-user-name');
  if (userEl) userEl.textContent = session.name;
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      sessionStorage.removeItem('session');
      window.location.href = 'login.html';
    });
  }

  // highlight active nav link
  const current = window.location.pathname.split('/').pop();
  document.querySelectorAll('.nav-links a').forEach(a => {
    if (a.getAttribute('href') === current) a.classList.add('active');
  });
}

// ---- Tasks page ----
function initTasks() {
  if (!requireAuth()) return;
  initNav();

  let tasks = getTasks();
  let filterStatus = 'all';
  let filterPriority = 'all';
  let searchQuery = '';

  function updateStats() {
    const total = tasks.length;
    const completed = tasks.filter(t => t.status === 'completed').length;
    const pending = total - completed;
    const high = tasks.filter(t => t.priority === 'high' && t.status === 'pending').length;
    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-pending').textContent = pending;
    document.getElementById('stat-completed').textContent = completed;
    document.getElementById('stat-high').textContent = high;
  }

  function renderTasks() {
    let filtered = tasks.filter(t => {
      if (filterStatus !== 'all' && t.status !== filterStatus) return false;
      if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
      if (searchQuery && !t.title.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    });

    const list = document.getElementById('task-list');
    if (filtered.length === 0) {
      list.innerHTML = `<li class="empty-state"><div class="icon">📭</div><p>タスクが見つかりません</p></li>`;
      return;
    }

    list.innerHTML = filtered.map(task => `
      <li class="task-item ${task.status === 'completed' ? 'completed' : ''}" data-id="${task.id}">
        <input type="checkbox" class="task-checkbox" ${task.status === 'completed' ? 'checked' : ''} data-id="${task.id}" title="完了にする">
        <div class="task-content">
          <div class="task-title">${escHtml(task.title)}</div>
          ${task.description ? `<div class="task-desc">${escHtml(task.description)}</div>` : ''}
          <div class="task-meta">
            <span class="badge badge-${task.priority}">${priorityLabel(task.priority)}</span>
            <span class="badge badge-${task.status}">${task.status === 'completed' ? '完了' : '未完了'}</span>
            ${task.dueDate ? `<span class="badge badge-date">期限: ${task.dueDate}</span>` : ''}
          </div>
        </div>
        <div class="task-actions">
          <button class="btn btn-sm btn-danger delete-btn" data-id="${task.id}" title="削除">削除</button>
        </div>
      </li>
    `).join('');

    list.querySelectorAll('.task-checkbox').forEach(cb => {
      cb.addEventListener('change', (e) => {
        const id = e.target.dataset.id;
        tasks = tasks.map(t => t.id === id ? { ...t, status: e.target.checked ? 'completed' : 'pending' } : t);
        saveTasks(tasks);
        renderTasks();
        updateStats();
        showToast(e.target.checked ? 'タスクを完了しました ✓' : 'タスクを未完了に戻しました');
      });
    });

    list.querySelectorAll('.delete-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.target.dataset.id;
        if (confirm('このタスクを削除しますか？')) {
          tasks = tasks.filter(t => t.id !== id);
          saveTasks(tasks);
          renderTasks();
          updateStats();
          showToast('タスクを削除しました');
        }
      });
    });
  }

  document.getElementById('filter-status').addEventListener('change', (e) => {
    filterStatus = e.target.value;
    renderTasks();
  });

  document.getElementById('filter-priority').addEventListener('change', (e) => {
    filterPriority = e.target.value;
    renderTasks();
  });

  document.getElementById('search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderTasks();
  });

  const addBtn = document.getElementById('add-task-btn');
  if (addBtn) addBtn.addEventListener('click', () => { window.location.href = 'add-task.html'; });

  updateStats();
  renderTasks();
}

// ---- Add Task page ----
function initAddTask() {
  if (!requireAuth()) return;
  initNav();

  document.getElementById('add-task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = document.getElementById('title').value.trim();
    const description = document.getElementById('description').value.trim();
    const priority = document.getElementById('priority').value;
    const dueDate = document.getElementById('due-date').value;

    if (!title) { alert('タイトルを入力してください'); return; }

    const tasks = getTasks();
    const newTask = {
      id: Date.now().toString(),
      title,
      description,
      priority,
      status: 'pending',
      dueDate,
      createdAt: new Date().toISOString().split('T')[0],
    };
    tasks.unshift(newTask);
    saveTasks(tasks);
    showToast('タスクを追加しました ✓');
    setTimeout(() => { window.location.href = 'tasks.html'; }, 800);
  });

  document.getElementById('cancel-btn').addEventListener('click', () => {
    window.location.href = 'tasks.html';
  });
}

// ---- Home page ----
function initHome() {
  initNav();
  const session = getSession();
  const ctaBtn = document.getElementById('cta-btn');
  if (ctaBtn) {
    ctaBtn.href = session ? 'tasks.html' : 'login.html';
    ctaBtn.textContent = session ? 'タスク一覧を見る' : 'ログインして始める';
  }
}

function priorityLabel(p) {
  return { high: '高', medium: '中', low: '低' }[p] || p;
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
