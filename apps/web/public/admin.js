(() => {
  const loginCard = document.getElementById('loginCard');
  const changePassCard = document.getElementById('changePassCard');
  const staffCard = document.getElementById('staffCard');
  const dashboardCard = document.getElementById('dashboardCard');
  const adminUser = document.getElementById('adminUser');
  const adminPass = document.getElementById('adminPass');
  const loginBtn = document.getElementById('loginBtn');
  const adminLoginMsg = document.getElementById('adminLoginMsg');
  const staffLoginId = document.getElementById('staffLoginId');
  const staffLoginPass = document.getElementById('staffLoginPass');
  const staffLoginBtn = document.getElementById('staffLoginBtn');
  const staffLoginMsg = document.getElementById('staffLoginMsg');
  const cpCurrentPass = document.getElementById('cpCurrentPass');
  const cpNewPass = document.getElementById('cpNewPass');
  const changePassBtn = document.getElementById('changePassBtn');
  const cpMsg = document.getElementById('cpMsg');
  const queueStatusBadge = document.getElementById('queueStatusBadge');
  const pauseToggleBtn = document.getElementById('pauseToggleBtn');
  const refreshBtn = document.getElementById('refreshBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const staffLogoutBtn = document.getElementById('staffLogoutBtn');
  const staffRefreshBtn = document.getElementById('staffRefreshBtn');
  const staffWelcome = document.getElementById('staffWelcome');

  let authToken = null;
  let pendingStaffId = null;
  let queuePaused = true;

  const authHeaders = () => ({ Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' });
  const td = (text) => { const el = document.createElement('td'); el.textContent = String(text ?? ''); return el; };

  function showOnly(card) {
    for (const c of [loginCard, changePassCard, staffCard, dashboardCard]) c.style.display = 'none';
    card.style.display = 'block';
  }

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.style.display = 'none');
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).style.display = 'block';
    });
  });

  async function loadAdminAll() {
    const [settingsRes, queueRes, gwRes, staffRes] = await Promise.all([
      fetch('/api/admin/settings', { headers: authHeaders() }),
      fetch('/api/admin/queue', { headers: authHeaders() }),
      fetch('/api/admin/gateway-status', { headers: authHeaders() }),
      fetch('/api/admin/staff', { headers: authHeaders() })
    ]);
    if (settingsRes.ok) {
      const s = await settingsRes.json();
      queuePaused = Boolean(s.queuePaused);
      queueStatusBadge.textContent = queuePaused ? 'Queue Paused' : 'Queue Active';
      queueStatusBadge.className = `badge ${queuePaused ? 'badge-warn' : 'badge-ok'}`;
      pauseToggleBtn.textContent = queuePaused ? 'Resume Queue' : 'Pause Queue';
    }
    if (queueRes.ok) renderQueue(await queueRes.json());
    if (gwRes.ok) renderGateways(await gwRes.json());
    if (staffRes.ok) renderStaff(await staffRes.json());
    await loadHistory();
  }

  function renderGateways(list) {
    const body = document.getElementById('gatewayTableBody');
    body.innerHTML = '';
    if (!Array.isArray(list) || list.length === 0) {
      const tr = document.createElement('tr');
      const cell = td('No gateway heartbeats recorded yet.'); cell.colSpan = 6; tr.appendChild(cell); body.appendChild(tr); return;
    }
    for (const g of list) {
      const tr = document.createElement('tr');
      tr.appendChild(td(g.agentId));
      tr.appendChild(td(g.hostname));
      tr.appendChild(td(g.osVersion));
      tr.appendChild(td(g.status));
      tr.appendChild(td(new Date(g.lastSeenAt).toLocaleString()));
      tr.appendChild(td((g.printers || []).map(p => `${p.id} (${p.isOnline ? 'online' : 'offline'})`).join(', ')));
      body.appendChild(tr);
    }
  }

  function renderQueue(list) {
    const body = document.getElementById('queueTableBody');
    body.innerHTML = '';
    if (!Array.isArray(list) || list.length === 0) {
      const tr = document.createElement('tr');
      const cell = td('Queue is empty.'); cell.colSpan = 6; tr.appendChild(cell); body.appendChild(tr); return;
    }
    for (const j of list) {
      const tr = document.createElement('tr');
      tr.appendChild(td(new Date(j.createdAt).toLocaleTimeString()));
      tr.appendChild(td(j.employeeName || j.userId));
      tr.appendChild(td(j.originalFileName));
      tr.appendChild(td(j.printerId));
      tr.appendChild(td(j.status));
      const actionTd = document.createElement('td');
      if (!['completed', 'failed', 'cancelled'].includes(j.status)) {
        const b = document.createElement('button');
        b.className = 'btn btn-danger'; b.textContent = 'Cancel';
        b.onclick = async () => { await fetch(`/api/admin/queue/${j.id}/cancel`, { method: 'POST', headers: authHeaders() }); loadAdminAll(); };
        actionTd.appendChild(b);
      }
      tr.appendChild(actionTd);
      body.appendChild(tr);
    }
  }

  async function loadHistory() {
    const q = encodeURIComponent(document.getElementById('historySearch').value.trim());
    const st = encodeURIComponent(document.getElementById('historyStatus').value);
    const res = await fetch(`/api/admin/history?q=${q}&status=${st}`, { headers: authHeaders() });
    if (!res.ok) return;
    const list = await res.json();
    const body = document.getElementById('historyTableBody');
    body.innerHTML = '';
    if (!Array.isArray(list) || list.length === 0) {
      const tr = document.createElement('tr');
      const cell = td('No matching history records.'); cell.colSpan = 7; tr.appendChild(cell); body.appendChild(tr); return;
    }
    for (const j of list) {
      const tr = document.createElement('tr');
      tr.appendChild(td(j.id)); tr.appendChild(td(j.employeeName || j.userId));
      tr.appendChild(td(j.userRole || 'guest')); tr.appendChild(td(j.originalFileName));
      tr.appendChild(td(j.printerId)); tr.appendChild(td(j.settings?.copies ?? 1)); tr.appendChild(td(j.status));
      body.appendChild(tr);
    }
  }

  function renderStaff(list) {
    const body = document.getElementById('staffTableBody');
    body.innerHTML = '';
    if (!Array.isArray(list) || list.length === 0) {
      const tr = document.createElement('tr');
      const cell = td('No staff accounts created yet.'); cell.colSpan = 6; tr.appendChild(cell); body.appendChild(tr); return;
    }
    for (const s of list) {
      const tr = document.createElement('tr');
      tr.appendChild(td(s.staffId)); tr.appendChild(td(s.displayName)); tr.appendChild(td(s.role));
      tr.appendChild(td(s.isActive ? (s.mustChangePassword ? 'Active (Temp PW)' : 'Active') : 'Disabled'));
      tr.appendChild(td(s.lastLoginAt ? new Date(s.lastLoginAt).toLocaleString() : 'Never'));
      const act = document.createElement('td');
      const rev = document.createElement('button');
      rev.className = 'btn btn-danger'; rev.textContent = 'Revoke Sessions';
      rev.onclick = async () => { await fetch(`/api/admin/staff/${s.id}/revoke-sessions`, { method: 'POST', headers: authHeaders() }); loadAdminAll(); };
      act.appendChild(rev); tr.appendChild(act); body.appendChild(tr);
    }
  }

  async function loadStaffHistory() {
    const res = await fetch('/api/staff/me/history', { headers: authHeaders() });
    const body = document.getElementById('staffHistoryBody');
    body.innerHTML = '';
    if (!res.ok) return;
    const list = await res.json();
    if (!Array.isArray(list) || list.length === 0) {
      const tr = document.createElement('tr');
      const cell = td('No print jobs yet.'); cell.colSpan = 6; tr.appendChild(cell); body.appendChild(tr); return;
    }
    for (const j of list) {
      const tr = document.createElement('tr');
      tr.appendChild(td(j.id)); tr.appendChild(td(j.originalFileName)); tr.appendChild(td(j.printerId));
      tr.appendChild(td(j.settings?.copies ?? 1)); tr.appendChild(td(j.status)); tr.appendChild(td(new Date(j.createdAt).toLocaleString()));
      body.appendChild(tr);
    }
  }

  loginBtn.addEventListener('click', async () => {
    adminLoginMsg.textContent = '';
    const res = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: adminUser.value, password: adminPass.value })
    });
    const json = await res.json();
    if (!res.ok || !json.success) { adminLoginMsg.textContent = json.error || 'Login failed.'; return; }
    authToken = json.token;
    showOnly(dashboardCard);
    loadAdminAll();
  });

  staffLoginBtn.addEventListener('click', async () => {
    staffLoginMsg.textContent = '';
    const res = await fetch('/api/staff/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staffId: staffLoginId.value.trim(), password: staffLoginPass.value })
    });
    const json = await res.json();
    if (!res.ok || !json.success) { staffLoginMsg.textContent = json.error || 'Login failed.'; return; }
    authToken = json.token;
    if (json.mustChangePassword) {
      pendingStaffId = staffLoginId.value.trim();
      cpCurrentPass.value = staffLoginPass.value;
      showOnly(changePassCard);
      return;
    }
    staffWelcome.textContent = `Staff Portal — ${json.user?.displayName || staffLoginId.value}`;
    showOnly(staffCard);
    loadStaffHistory();
  });

  changePassBtn.addEventListener('click', async () => {
    cpMsg.textContent = '';
    const res = await fetch('/api/staff/change-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staffId: pendingStaffId, currentPassword: cpCurrentPass.value, newPassword: cpNewPass.value })
    });
    const json = await res.json();
    if (!res.ok || !json.success) { cpMsg.textContent = json.error || 'Password update failed.'; return; }
    showOnly(staffCard);
    loadStaffHistory();
  });

  pauseToggleBtn.addEventListener('click', async () => {
    await fetch('/api/admin/settings', {
      method: 'POST', headers: authHeaders(),
      body: JSON.stringify({ queuePaused: !queuePaused })
    });
    loadAdminAll();
  });

  document.getElementById('createStaffBtn').addEventListener('click', async () => {
    const msg = document.getElementById('staffAdminMsg'); msg.textContent = '';
    const res = await fetch('/api/admin/staff', {
      method: 'POST', headers: authHeaders(),
      body: JSON.stringify({
        staffId: document.getElementById('newStaffId').value.trim(),
        displayName: document.getElementById('newStaffName').value.trim(),
        email: document.getElementById('newStaffEmail').value.trim(),
        role: document.getElementById('newStaffRole').value,
        tempPassword: document.getElementById('newStaffTempPass').value
      })
    });
    const json = await res.json();
    if (!res.ok || !json.success) { msg.textContent = json.error || 'Failed to create staff.'; return; }
    msg.textContent = 'Staff account created with temporary password.';
    loadAdminAll();
  });

  document.getElementById('historyFilterBtn').addEventListener('click', loadHistory);
  document.getElementById('exportCsvBtn').addEventListener('click', async () => {
    const res = await fetch('/api/admin/history/export', { headers: authHeaders() });
    if (!res.ok) return;
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'printbridge-history.csv';
    a.click();
  });

  refreshBtn.addEventListener('click', loadAdminAll);
  staffRefreshBtn.addEventListener('click', loadStaffHistory);
  logoutBtn.addEventListener('click', () => { authToken = null; showOnly(loginCard); });
  staffLogoutBtn.addEventListener('click', () => { authToken = null; showOnly(loginCard); });
})();
