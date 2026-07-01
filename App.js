Taskrail.requireAuth();

const user = Taskrail.getUser();
document.getElementById('usernameTag').textContent = user ? `@${user.username}` : '';

document.getElementById('logoutBtn').addEventListener('click', () => {
  Taskrail.clearToken();
  location.href = 'login.html';
});

let tasks = [];

const columns = { 'todo': 'col-todo', 'in-progress': 'col-in-progress', 'done': 'col-done' };

function fmtDate(d) {
  if (!d) return null;
  const date = new Date(d + 'T00:00:00');
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function isOverdue(task) {
  if (!task.dueDate || task.status === 'done') return false;
  return new Date(task.dueDate + 'T23:59:59') < new Date();
}

function renderBoard() {
  const bodies = { todo: [], 'in-progress': [], done: [] };
  for (const t of tasks) bodies[t.status]?.push(t);

  for (const status of Object.keys(columns)) {
    const el = document.getElementById(columns[status]);
    document.getElementById(`count-${status}`).textContent = bodies[status].length;
    el.innerHTML = '';
    if (bodies[status].length === 0) {
      el.innerHTML = `<div class="empty-hint">No tasks here yet</div>`;
      continue;
    }
    for (const task of bodies[status].sort((a, b) => b.createdAt - a.createdAt)) {
      el.appendChild(renderCard(task));
    }
  }
}

function renderCard(task) {
  const card = document.createElement('div');
  card.className = `task-card priority-${task.priority}`;
  card.dataset.id = task.id;

  const overdue = isOverdue(task);
  const dueTag = task.dueDate
    ? `<span class="tag ${overdue ? 'overdue' : 'due'}">${overdue ? 'Overdue · ' : 'Due '}${fmtDate(task.dueDate)}</span>`
    : '';

  const nextStatusMap = { todo: 'in-progress', 'in-progress': 'done', done: 'todo' };
  const nextLabelMap = { todo: 'Start', 'in-progress': 'Complete', done: 'Reopen' };
  const nextStatus = nextStatusMap[task.status];

  card.innerHTML = `
    <div class="row1">
      <h3>${escapeHtml(task.title)}</h3>
    </div>
    ${task.description ? `<p>${escapeHtml(task.description)}</p>` : ''}
    <div class="meta">
      <span class="tag ${task.priority}">${task.priority}</span>
      ${dueTag}
    </div>
    <div class="card-actions">
      <button class="advance-btn">${nextLabelMap[task.status]}</button>
      <button class="edit-btn">Edit</button>
      <button class="delete">Delete</button>
    </div>
  `;

  card.querySelector('.advance-btn').addEventListener('click', () => updateTask(task.id, { status: nextStatus }));
  card.querySelector('.edit-btn').addEventListener('click', () => openModal(task));
  card.querySelector('.delete').addEventListener('click', () => deleteTask(task.id));

  return card;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ---------- CRUD ----------
async function loadTasks() {
  tasks = await Taskrail.api('/api/tasks');
  renderBoard();
}

async function createTask(payload) {
  const task = await Taskrail.api('/api/tasks', 'POST', payload);
  tasks.push(task);
  renderBoard();
}

async function updateTask(id, payload) {
  const updated = await Taskrail.api(`/api/tasks/${id}`, 'PUT', payload);
  const idx = tasks.findIndex(t => t.id === id);
  if (idx !== -1) tasks[idx] = updated;
  renderBoard();
}

async function deleteTask(id) {
  if (!confirm('Delete this task? This cannot be undone.')) return;
  await Taskrail.api(`/api/tasks/${id}`, 'DELETE');
  tasks = tasks.filter(t => t.id !== id);
  renderBoard();
}

// ---------- Modal ----------
const overlay = document.getElementById('modalOverlay');
const form = document.getElementById('taskForm');

function openModal(task) {
  document.getElementById('modalTitle').textContent = task ? 'Edit task' : 'New task';
  document.getElementById('submitBtn').textContent = task ? 'Save changes' : 'Create task';
  document.getElementById('taskId').value = task ? task.id : '';
  document.getElementById('title').value = task ? task.title : '';
  document.getElementById('description').value = task ? task.description : '';
  document.getElementById('priority').value = task ? task.priority : 'medium';
  document.getElementById('status').value = task ? task.status : 'todo';
  document.getElementById('dueDate').value = task ? (task.dueDate || '') : '';
  overlay.classList.add('show');
  document.getElementById('title').focus();
}

function closeModal() {
  overlay.classList.remove('show');
  form.reset();
}

document.getElementById('newTaskBtn').addEventListener('click', () => openModal(null));
document.getElementById('cancelBtn').addEventListener('click', closeModal);
overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('taskId').value;
  const payload = {
    title: document.getElementById('title').value.trim(),
    description: document.getElementById('description').value.trim(),
    priority: document.getElementById('priority').value,
    status: document.getElementById('status').value,
    dueDate: document.getElementById('dueDate').value || null,
  };
  try {
    if (id) await updateTask(id, payload);
    else await createTask(payload);
    closeModal();
  } catch (err) {
    alert(err.message);
  }
});

// ---------- Live updates (SSE) ----------
function connectLive() {
  const token = Taskrail.getToken();
  const es = new EventSource(`/api/events?token=${encodeURIComponent(token)}`);
  const liveLabel = document.getElementById('liveLabel');

  es.addEventListener('task-created', (e) => {
    const task = JSON.parse(e.data);
    if (!tasks.find(t => t.id === task.id)) { tasks.push(task); renderBoard(); }
  });
  es.addEventListener('task-updated', (e) => {
    const task = JSON.parse(e.data);
    const idx = tasks.findIndex(t => t.id === task.id);
    if (idx !== -1) { tasks[idx] = task; renderBoard(); }
  });
  es.addEventListener('task-deleted', (e) => {
    const { id } = JSON.parse(e.data);
    tasks = tasks.filter(t => t.id !== id);
    renderBoard();
  });
  es.onerror = () => { liveLabel.textContent = 'Reconnecting…'; };
  es.onopen = () => { liveLabel.textContent = 'Live'; };
}

loadTasks();
connectLive();
