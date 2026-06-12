const API = '/api';

// 全局状态
let currentCandidates = [];
let currentExamTypeId = null;
let currentLeaveIndex = -1;

// 页面导航
document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const page = btn.dataset.page;
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        document.getElementById('page-' + page).classList.add('active');
        if (page === 'dashboard') loadDashboard();
        if (page === 'teachers') loadTeachers();
        if (page === 'exams') loadExams();
        if (page === 'history') loadHistory();
        if (page === 'schedule') loadExamTypesForSelect();
    });
});

// Toast 提示
function toast(msg, type = 'info') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast toast-' + type;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3000);
}

// 弹窗辅助
function openModal(id) { document.getElementById(id).classList.add('show'); }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }

// 首页
async function loadDashboard() {
    try {
        const [teachers, exams, history, positions, stats] = await Promise.all([
            fetch(API + '/teachers').then(r => r.json()),
            fetch(API + '/exams').then(r => r.json()),
            fetch(API + '/schedule/history').then(r => r.json()),
            fetch(API + '/roll-position').then(r => r.json()),
            fetch(API + '/teacher-stats').then(r => r.json()),
        ]);
        document.getElementById('statTeacherCount').textContent = teachers.length;
        document.getElementById('statExamCount').textContent = exams.length;
        document.getElementById('statHistoryCount').textContent = history.length;

        // 轮排进度表
        const container = document.getElementById('rollProgressTable');
        if (positions.length === 0) {
            container.innerHTML = '<div class="empty-state"><div class="empty-icon"></div>暂无数据</div>';
        } else {
            let html = '<table><thead><tr><th>考试名称</th><th>当前轮排位置</th><th>教师总数</th><th>进度</th></tr></thead><tbody>';
            positions.forEach(p => {
                const pct = p.total_teachers > 0 ? Math.round(p.current_position / p.total_teachers * 100) : 0;
                html += `<tr>
                    <td>${esc(p.exam_name)}</td>
                    <td>第 ${p.current_position + 1} 位</td>
                    <td>${p.total_teachers}</td>
                    <td>
                        <div style="display:flex;align-items:center;gap:8px;">
                            <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
                            <span style="font-size:12px;color:#64748b;">${pct}%</span>
                        </div>
                    </td></tr>`;
            });
            html += '</tbody></table>';
            container.innerHTML = html;
        }

        // 教师监考统计
        const statsBody = document.getElementById('teacherStatsBody');
        if (stats.length === 0) {
            statsBody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:32px;">暂无排考数据</td></tr>';
        } else {
            statsBody.innerHTML = stats.map((s, i) => `
                <tr>
                    <td>${i + 1}</td>
                    <td>${esc(s.name)}</td>
                    <td>${esc(s.department || '-')}</td>
                    <td>${s.total} 次</td>
                    <td>${s.replaced || 0}</td>
                    <td>${s.skipped || 0}</td>
                    <td style="font-size:13px;">${s.last_date ? s.last_date.slice(0,10) : '-'}</td>
                </tr>`).join('');
        }
    } catch (e) {
        console.error(e);
    }
}

// 教师管理
async function loadTeachers() {
    try {
        const name = document.getElementById('filterTeacherName').value;
        const dept = document.getElementById('filterTeacherDepartment').value;
        const gender = document.getElementById('filterTeacherGender').value;
        const params = new URLSearchParams();
        if (name) params.set('name', name);
        if (dept) params.set('department', dept);
        if (gender) params.set('gender', gender);

        const res = await fetch(API + '/teachers?' + params);
        const teachers = await res.json();
        const tbody = document.getElementById('teacherTableBody');
        if (teachers.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;padding:32px;color:#64748b;">暂无教师数据</td></tr>';
        } else {
            tbody.innerHTML = teachers.map(t => `
                <tr>
                    <td>${t.photo ? `<img src="${esc(t.photo)}" style="width:40px;height:52px;object-fit:cover;border-radius:4px;">` : '<span style="color:#ccc;">-</span>'}</td>
                    <td>${esc(t.name)}</td>
                    <td>${esc(t.gender || '-')}</td>
                    <td>${esc(t.phone || '-')}</td>
                    <td>${esc(t.job_num || '-')}</td>
                    <td>${esc(t.id_card || '-')}</td>
                    <td>${esc(t.department || '-')}</td>
                    <td>
                        <button class="btn btn-outline btn-sm" onclick="editTeacher(${t.id})">编辑</button>
                        <button class="btn btn-danger btn-sm" onclick="deleteTeacher(${t.id},'${esc(t.name)}')">删除</button>
                    </td></tr>`).join('');
        }
        // 更新院系筛选下拉框
        await loadDepartments();
    } catch (e) {
        console.error(e);
    }
}

async function loadDepartments() {
    try {
        const res = await fetch(API + '/departments');
        const depts = await res.json();
        const select = document.getElementById('filterTeacherDepartment');
        const currentVal = select.value;
        select.innerHTML = '<option value="">全部院系</option>' +
            depts.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('');
        select.value = currentVal;
    } catch (e) { console.error(e); }
}

function resetTeacherFilter() {
    document.getElementById('filterTeacherName').value = '';
    document.getElementById('filterTeacherDepartment').value = '';
    document.getElementById('filterTeacherGender').value = '';
    loadTeachers();
}

function showTeacherModal() {
    document.getElementById('teacherModalTitle').textContent = '新增教师';
    document.getElementById('teacherId').value = '';
    document.getElementById('teacherName').value = '';
    document.getElementById('teacherGender').value = '男';
    document.getElementById('teacherPhone').value = '';
    document.getElementById('teacherJobNum').value = '';
    document.getElementById('teacherIdCard').value = '';
    document.getElementById('teacherDepartment').value = '';
    document.getElementById('teacherPhoto').value = '';
    document.getElementById('photoPreview').innerHTML = '<span>点击上传照片</span>';
    openModal('teacherModal');
}

async function editTeacher(id) {
    try {
        const res = await fetch(API + '/teachers');
        const teachers = await res.json();
        const t = teachers.find(t => t.id === id);
        if (!t) return;
        document.getElementById('teacherModalTitle').textContent = '编辑教师';
        document.getElementById('teacherId').value = t.id;
        document.getElementById('teacherName').value = t.name || '';
        document.getElementById('teacherGender').value = t.gender || '男';
        document.getElementById('teacherPhone').value = t.phone || '';
        document.getElementById('teacherJobNum').value = t.job_num || '';
        document.getElementById('teacherIdCard').value = t.id_card || '';
        document.getElementById('teacherDepartment').value = t.department || '';
        const preview = document.getElementById('photoPreview');
        if (t.photo) {
            preview.innerHTML = `<img src="${esc(t.photo)}" alt="照片">`;
        } else {
            preview.innerHTML = '<span>点击上传照片</span>';
        }
        openModal('teacherModal');
    } catch (e) { console.error(e); }
}

async function saveTeacher() {
    const id = document.getElementById('teacherId').value;
    const data = {
        name: document.getElementById('teacherName').value.trim(),
        gender: document.getElementById('teacherGender').value,
        phone: document.getElementById('teacherPhone').value.trim(),
        job_num: document.getElementById('teacherJobNum').value.trim(),
        id_card: document.getElementById('teacherIdCard').value.trim(),
        department: document.getElementById('teacherDepartment').value.trim(),
        photo: document.getElementById('photoPreview').querySelector('img')?.src || '',
    };
    if (!data.name) { toast('请输入姓名', 'error'); return; }
    if (!data.id_card) { toast('请输入身份证号', 'error'); return; }

    try {
        const url = id ? API + '/teachers/' + id : API + '/teachers';
        const method = id ? 'PUT' : 'POST';
        const res = await fetch(url, {
            method, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        if (res.ok) {
            toast(id ? '教师信息已更新' : '教师已添加', 'success');
            closeModal('teacherModal');
            loadTeachers();
        } else {
            const err = await res.json();
            toast(err.error || '操作失败', 'error');
        }
    } catch (e) { toast('网络错误', 'error'); }
}

async function deleteTeacher(id, name) {
    if (!confirm(`确定删除教师"${name}"吗？此操作不可恢复。`)) return;
    try {
        await fetch(API + '/teachers/' + id, { method: 'DELETE' });
        toast('教师已删除', 'success');
        loadTeachers();
    } catch (e) { toast('删除失败', 'error'); }
}

// Photo preview
function previewPhoto(input) {
    const file = input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        document.getElementById('photoPreview').innerHTML = `<img src="${e.target.result}" alt="照片">`;
    };
    reader.readAsDataURL(file);
}

// 考试类型管理
async function loadExams() {
    try {
        const [examsRes, positionsRes] = await Promise.all([
            fetch(API + '/exams'),
            fetch(API + '/roll-position'),
        ]);
        const exams = await examsRes.json();
        const positions = await positionsRes.json();
        const posMap = {};
        positions.forEach(p => { posMap[p.exam_id] = p.current_position; });
        const tbody = document.getElementById('examTableBody');
        if (exams.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;">暂无考试类型</td></tr>';
        } else {
            tbody.innerHTML = exams.map(e => `
                <tr>
                    <td>${e.id}</td>
                    <td>${esc(e.name)}</td>
                    <td>${esc(e.code || '-')}</td>
                    <td>第 ${(posMap[e.id] || 0) + 1} 位</td>
                    <td>
                        <button class="btn btn-outline btn-sm" onclick="editExam(${e.id})">编辑</button>
                        <button class="btn btn-danger btn-sm" onclick="deleteExam(${e.id},'${esc(e.name)}')">删除</button>
                    </td></tr>`).join('');
        }
    } catch (e) { console.error(e); }
}

function showExamModal() {
    document.getElementById('examModalTitle').textContent = '新增考试类型';
    document.getElementById('examId').value = '';
    document.getElementById('examName').value = '';
    document.getElementById('examCode').value = '';
    openModal('examModal');
}

async function editExam(id) {
    try {
        const res = await fetch(API + '/exams');
        const exams = await res.json();
        const e = exams.find(x => x.id === id);
        if (!e) return;
        document.getElementById('examModalTitle').textContent = '编辑考试类型';
        document.getElementById('examId').value = e.id;
        document.getElementById('examName').value = e.name;
        document.getElementById('examCode').value = e.code || '';
        openModal('examModal');
    } catch (e) { console.error(e); }
}

async function saveExam() {
    const id = document.getElementById('examId').value;
    const data = {
        name: document.getElementById('examName').value.trim(),
        code: document.getElementById('examCode').value.trim(),
    };
    if (!data.name) { toast('请输入考试名称', 'error'); return; }
    try {
        const url = id ? API + '/exams/' + id : API + '/exams';
        const method = id ? 'PUT' : 'POST';
        const res = await fetch(url, {
            method, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
        if (res.ok) {
            toast(id ? '考试类型已更新' : '考试类型已添加', 'success');
            closeModal('examModal');
            loadExams();
        } else {
            const err = await res.json();
            toast(err.error || '操作失败', 'error');
        }
    } catch (e) { toast('网络错误', 'error'); }
}

async function deleteExam(id, name) {
    if (!confirm(`确定删除"${name}"吗？相关轮排记录也将被清理。`)) return;
    try {
        await fetch(API + '/exams/' + id, { method: 'DELETE' });
        toast('考试类型已删除', 'success');
        loadExams();
    } catch (e) { toast('删除失败', 'error'); }
}

// 排考
async function loadExamTypesForSelect() {
    try {
        const res = await fetch(API + '/exams');
        const exams = await res.json();
        const select = document.getElementById('scheduleExamType');
        select.innerHTML = '<option value="">请选择考试类型</option>' +
            exams.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
    } catch (e) { console.error(e); }
}

async function generateCandidates() {
    const examTypeId = document.getElementById('scheduleExamType').value;
    const count = parseInt(document.getElementById('scheduleCount').value);
    if (!examTypeId) { toast('请选择考试类型', 'error'); return; }
    if (!count || count < 1) { toast('请输入有效的监考人数', 'error'); return; }

    try {
        const res = await fetch(API + '/schedule/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ exam_type_id: parseInt(examTypeId), count }),
        });
        if (!res.ok) {
            const err = await res.json();
            toast(err.error || '生成失败', 'error');
            return;
        }
        const data = await res.json();
        currentCandidates = data.candidates.map(c => ({
            ...c,
            status: 'pending',
            note: '正常排考',
            actual_id: c.id,
            actual_name: c.name,
            original_id: c.id,
        }));
        currentExamTypeId = examTypeId;

        document.getElementById('candidateInfo').textContent =
            `（${data.exam_name} | 从第 ${data.current_position + 1} 位开始 | 共 ${data.total_teachers} 名教师）`;
        renderCandidates();
        document.getElementById('candidateCard').style.display = '';
        window.scrollTo({ top: document.getElementById('candidateCard').offsetTop - 80, behavior: 'smooth' });
    } catch (e) { toast('网络错误', 'error'); }
}

function renderCandidates() {
    const tbody = document.getElementById('candidateTableBody');
    tbody.innerHTML = currentCandidates.map((c, i) => {
        let badgeHtml = '';
        if (c.note === '正常排考') badgeHtml = '<span class="badge badge-normal">正常</span>';
        else if (c.note.includes('私事')) badgeHtml = '<span class="badge badge-personal">私事请假(替换)</span>';
        else if (c.note.includes('公事') || c.note.includes('跳过')) badgeHtml = '<span class="badge badge-official">公事/报备(跳过)</span>';
        else badgeHtml = '<span class="badge badge-pending">待处理</span>';

        return `<tr>
            <td>${c.order}</td>
            <td>${esc(c.actual_name)}${c.actual_id !== c.original_id ? ` <small style="color:#64748b;">(替${esc(c.name)})</small>` : ''}</td>
            <td>${esc(c.gender || '-')}</td>
            <td>${esc(c.department || '-')}</td>
            <td>${esc(c.phone || '-')}</td>
            <td>
                <button class="btn btn-outline btn-sm" onclick="openLeaveModal(${i})">处理请假</button>
            </td>
            <td>${badgeHtml}</td>
        </tr>`;
    }).join('');
}

function openLeaveModal(index) {
    currentLeaveIndex = index;
    const c = currentCandidates[index];
    document.getElementById('leaveTeacherName').textContent = c.name + ' (' + (c.department || '') + ')';
    document.getElementById('leaveType').value = '';
    document.getElementById('replaceGroup').style.display = 'none';
    openModal('leaveModal');
}

function onLeaveTypeChange() {
    const type = document.getElementById('leaveType').value;
    const replaceGroup = document.getElementById('replaceGroup');
    if (type === 'personal') {
        replaceGroup.style.display = '';
        loadAvailableTeachers();
    } else {
        replaceGroup.style.display = 'none';
    }
}

async function loadAvailableTeachers() {
    try {
        const res = await fetch(API + '/teachers');
        const teachers = await res.json();
        const c = currentCandidates[currentLeaveIndex];
        // 排除当前候选名单中已有的人
        const candidateIds = new Set(currentCandidates.map(x => x.actual_id));
        const available = teachers.filter(t => !candidateIds.has(t.id));
        const select = document.getElementById('replaceTeacher');
        select.innerHTML = '<option value="">请选择替换教师</option>' +
            available.map(t => `<option value="${t.id}">${esc(t.name)} - ${esc(t.department || '')}</option>`).join('');
    } catch (e) { console.error(e); }
}

function applyLeave() {
    const type = document.getElementById('leaveType').value;
    const c = currentCandidates[currentLeaveIndex];
    if (!type) { toast('请选择请假类型', 'error'); return; }

    if (type === 'personal') {
        const replaceId = document.getElementById('replaceTeacher').value;
        if (!replaceId) { toast('请选择替换教师', 'error'); return; }
        // 获取替换教师信息
        fetch(API + '/teachers')
            .then(r => r.json())
            .then(teachers => {
                const rt = teachers.find(t => t.id === parseInt(replaceId));
                if (!rt) { toast('替换教师不存在', 'error'); return; }
                c.actual_id = rt.id;
                c.actual_name = rt.name;
                c.note = '私事请假(替换)';
                // 更新性别等信息以显示
                c.gender = rt.gender || '';
                c.phone = rt.phone || '';
                c.department = rt.department || '';
                renderCandidates();
                closeModal('leaveModal');
                toast(`已将 ${c.name} 替换为 ${rt.name}，原轮排顺序保留`, 'success');
            });
    } else if (type === 'official') {
        // 公事/报备请假：跳过该教师，顺延下一位
        c.actual_id = c.original_id;
        c.actual_name = c.name;
        c.note = '公事/提前报备请假(跳过)';
        renderCandidates();
        closeModal('leaveModal');
        toast(`${c.name} 已标记为跳过，顺推下一位补位`, 'info');
    }
}

async function confirmSchedule() {
    if (currentCandidates.length === 0) { toast('无候选名单', 'error'); return; }
    if (!currentExamTypeId) { toast('请先选择考试类型', 'error'); return; }

    // 获取考试名称
    const examSelect = document.getElementById('scheduleExamType');
    const examName = examSelect.options[examSelect.selectedIndex]?.text || '';

    const payload = {
        exam_type_id: currentExamTypeId,
        exam_name: examName,
        schedule: currentCandidates.map(c => ({
            original_id: c.original_id,
            actual_id: c.actual_id,
            actual_name: c.actual_name,
            note: c.note,
        })),
    };

    try {
        const res = await fetch(API + '/schedule/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        if (res.ok) {
            const result = await res.json();
            toast('排考确认成功！', 'success');
            document.getElementById('candidateCard').style.display = 'none';
            currentCandidates = [];
            document.getElementById('scheduleCount').value = '1';
            // 自动跳转到历史页面
            setTimeout(() => {
                document.querySelector('[data-page="history"]').click();
            }, 500);
        } else {
            const err = await res.json();
            toast(err.error || '确认失败', 'error');
        }
    } catch (e) { toast('网络错误', 'error'); }
}

// 历史记录
async function loadHistory() {
    try {
        const examTypeId = document.getElementById('historyExamFilter').value;
        const params = examTypeId ? '?exam_type_id=' + examTypeId : '';
        const [historyRes, examsRes] = await Promise.all([
            fetch(API + '/schedule/history' + params),
            fetch(API + '/exams'),
        ]);
        const history = await historyRes.json();
        const exams = await examsRes.json();

        // 更新筛选下拉
        const filterSelect = document.getElementById('historyExamFilter');
        if (filterSelect.options.length <= 1) {
            filterSelect.innerHTML = '<option value="">全部考试类型</option>' +
                exams.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('');
        }

        const container = document.getElementById('historyList');
        if (history.length === 0) {
            container.innerHTML = '<div class="empty-state"><div class="empty-icon"></div>暂无排考记录</div>';
            return;
        }
        container.innerHTML = history.map(h => `
            <div class="history-card">
                <div class="history-card-header">
                    <span class="history-card-title">${esc(h.exam_name)}</span>
                    <span class="history-card-time">${esc(h.create_time)}</span>
                </div>
                <div style="margin-bottom:8px;font-size:13px;color:#64748b;">
                    监考人数：${h.schedule.length} 人
                    &nbsp;|&nbsp;
                    正常：${h.schedule.filter(s => s.note === '正常排考').length} 人
                    &nbsp;|&nbsp;
                    私事替换：${h.schedule.filter(s => s.note.includes('私事')).length} 人
                    &nbsp;|&nbsp;
                    公事跳过：${h.schedule.filter(s => s.note.includes('公事')).length} 人
                </div>
                <div class="history-card-actions export-btn-group">
                    <button class="btn btn-outline btn-sm" onclick="exportInvigilation(${h.id})">导出监考名单</button>
                    <button class="btn btn-outline btn-sm" onclick="exportStudentInfo(${h.id})">导出学员信息</button>
                    <button class="btn btn-outline btn-sm" onclick="exportPhotos(${h.id})">导出照片</button>
                    <button class="btn btn-outline btn-sm" onclick="exportNotice(${h.id})">通知单</button>
                    <button class="btn btn-primary btn-sm" onclick="exportAll(${h.id})">一键导出</button>
                </div>
            </div>`).join('');
    } catch (e) { console.error(e); }
}

function exportInvigilation(historyId) {
    window.open(API + '/export/invigilation-list/' + historyId, '_blank');
}
function exportStudentInfo(historyId) {
    window.open(API + '/export/student-info/' + historyId, '_blank');
}
function exportPhotos(historyId) {
    window.open(API + '/export/photos/' + historyId, '_blank');
}
function exportNotice(historyId) {
    window.open(API + '/export/notice/' + historyId, '_blank');
}
function exportAll(historyId) {
    window.open(API + '/export/all/' + historyId, '_blank');
}

// 暗色模式
function toggleDarkMode() {
    const html = document.documentElement;
    const icon = document.getElementById('themeIcon');
    if (html.classList.contains('dark')) {
        html.classList.remove('dark');
        icon.textContent = '◐';
        localStorage.setItem('theme', 'light');
    } else {
        html.classList.add('dark');
        icon.textContent = '◑';
        localStorage.setItem('theme', 'dark');
    }
}

// 启动时恢复主题
(function() {
    if (localStorage.getItem('theme') === 'dark') {
        document.documentElement.classList.add('dark');
        document.getElementById('themeIcon').textContent = '◑';
    }
})();

// 工具函数
function esc(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

// 点击遮罩关闭弹窗
document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', function(e) {
        if (e.target === modal) closeModal(modal.id);
    });
});

// 首页统计卡片点击跳转
document.getElementById('statTeachers').addEventListener('click', () => {
    document.querySelector('[data-page="teachers"]').click();
});
document.getElementById('statExams').addEventListener('click', () => {
    document.querySelector('[data-page="exams"]').click();
});
document.getElementById('statHistory').addEventListener('click', () => {
    document.querySelector('[data-page="history"]').click();
});

// 初始化
loadDashboard();
