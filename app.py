"""
监考轮排系统 - Flask后端
面向数据科学的编程语言期末大作业
"""
import os
import json
import base64
import io
import zipfile
from datetime import datetime
from copy import deepcopy

from flask import Flask, request, jsonify, send_file, render_template
from pypinyin import pinyin, Style
from openpyxl import Workbook
from openpyxl.styles import Font, Alignment, Border, Side, PatternFill
from openpyxl.utils import get_column_letter

app = Flask(__name__)
DATA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data', 'data.json')

# ── 数据读写 ──────────────────────────────────────────────────


def load_data():
    with open(DATA_FILE, 'r', encoding='utf-8') as f:
        return json.load(f)


def save_data(data):
    with open(DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def get_pinyin_key(name):
    """获取姓氏拼音首字母，用于排序"""
    if not name:
        return 'z'
    surname = name[0]
    py = pinyin(surname, style=Style.FIRST_LETTER)
    return py[0][0].lower() if py and py[0] else surname.lower()


# ── 前端页面 ──────────────────────────────────────────────────


@app.route('/')
def index():
    return render_template('index.html')


# ── 教师管理API ───────────────────────────────────────────────


@app.route('/api/teachers', methods=['GET'])
def get_teachers():
    """获取教师列表，支持筛选"""
    data = load_data()
    teachers = data.get('teachers', [])
    name = request.args.get('name', '').strip()
    department = request.args.get('department', '').strip()
    gender = request.args.get('gender', '').strip()
    if name:
        teachers = [t for t in teachers if name in t.get('name', '')]
    if department:
        teachers = [t for t in teachers if department in t.get('department', '')]
    if gender:
        teachers = [t for t in teachers if t.get('gender') == gender]
    # 按拼音排序
    teachers.sort(key=lambda t: get_pinyin_key(t.get('name', '')))
    return jsonify(teachers)


@app.route('/api/teachers', methods=['POST'])
def add_teacher():
    """新增教师"""
    data = load_data()
    teacher = request.json
    if not teacher.get('name'):
        return jsonify({'error': '姓名不能为空'}), 400
    if not teacher.get('id_card'):
        return jsonify({'error': '身份证号不能为空'}), 400
    # 检查身份证号唯一
    if any(t.get('id_card') == teacher['id_card'] for t in data.get('teachers', [])):
        return jsonify({'error': '该身份证号已存在'}), 400
    # 生成新ID
    existing_ids = [t.get('id', 0) for t in data.get('teachers', [])]
    teacher['id'] = max(existing_ids) + 1 if existing_ids else 1
    data.setdefault('teachers', []).append(teacher)
    save_data(data)
    return jsonify(teacher), 201


@app.route('/api/teachers/<int:teacher_id>', methods=['PUT'])
def update_teacher(teacher_id):
    """编辑教师信息"""
    data = load_data()
    teachers = data.get('teachers', [])
    for i, t in enumerate(teachers):
        if t.get('id') == teacher_id:
            updated = request.json
            # 检查身份证号唯一性（排除自身）
            if any(t2.get('id_card') == updated.get('id_card') and t2.get('id') != teacher_id
                   for t2 in teachers):
                return jsonify({'error': '该身份证号已存在'}), 400
            updated['id'] = teacher_id
            teachers[i] = updated
            save_data(data)
            return jsonify(updated)
    return jsonify({'error': '教师不存在'}), 404


@app.route('/api/teachers/<int:teacher_id>', methods=['DELETE'])
def delete_teacher(teacher_id):
    """删除教师"""
    data = load_data()
    teachers = data.get('teachers', [])
    data['teachers'] = [t for t in teachers if t.get('id') != teacher_id]
    save_data(data)
    return jsonify({'success': True})


# ── 考试类型管理API ─────────────────────────────────────────────


@app.route('/api/exams', methods=['GET'])
def get_exams():
    data = load_data()
    return jsonify(data.get('exams', []))


@app.route('/api/exams', methods=['POST'])
def add_exam():
    data = load_data()
    exam = request.json
    if not exam.get('name'):
        return jsonify({'error': '考试名称不能为空'}), 400
    existing_ids = [e.get('id', 0) for e in data.get('exams', [])]
    exam['id'] = max(existing_ids) + 1 if existing_ids else 1
    data.setdefault('exams', []).append(exam)
    # 初始化该考试的轮排位置
    data.setdefault('current_roll', {})[str(exam['id'])] = 0
    save_data(data)
    return jsonify(exam), 201


@app.route('/api/exams/<int:exam_id>', methods=['PUT'])
def update_exam(exam_id):
    data = load_data()
    exams = data.get('exams', [])
    for i, e in enumerate(exams):
        if e.get('id') == exam_id:
            updated = request.json
            updated['id'] = exam_id
            exams[i] = updated
            save_data(data)
            return jsonify(updated)
    return jsonify({'error': '考试类型不存在'}), 404


@app.route('/api/exams/<int:exam_id>', methods=['DELETE'])
def delete_exam(exam_id):
    data = load_data()
    data['exams'] = [e for e in data.get('exams', []) if e.get('id') != exam_id]
    # 清理轮排记录和历史
    data.setdefault('current_roll', {}).pop(str(exam_id), None)
    data['history'] = [h for h in data.get('history', []) if h.get('exam_type_id') != exam_id]
    save_data(data)
    return jsonify({'success': True})


# ── 核心轮排逻辑API ─────────────────────────────────────────────


@app.route('/api/schedule/generate', methods=['POST'])
def generate_schedule():
    """
    生成监考候选名单
    请求参数: { exam_type_id: int, count: int }
    返回: 按拼音排序的候选教师名单（从当前轮排位置开始）
    """
    data = load_data()
    exam_type_id = request.json.get('exam_type_id')
    count = request.json.get('count', 0)

    if not exam_type_id:
        return jsonify({'error': '请选择考试类型'}), 400
    if count <= 0:
        return jsonify({'error': '监考人数必须大于0'}), 400

    # 获取考试信息
    exam = next((e for e in data.get('exams', []) if e.get('id') == exam_type_id), None)
    if not exam:
        return jsonify({'error': '考试类型不存在'}), 404

    # 获取所有教师，按姓氏拼音排序
    teachers = sorted(data.get('teachers', []),
                      key=lambda t: get_pinyin_key(t.get('name', '')))

    if not teachers:
        return jsonify({'error': '教师库为空，请先添加教师'}), 400

    total = len(teachers)
    current_roll = data.get('current_roll', {}).get(str(exam_type_id), 0)

    # 从current_roll位置开始，循环取count个
    candidates = []
    for i in range(count):
        idx = (current_roll + i) % total
        candidates.append({
            'index': idx,
            'order': i + 1,
            'id': teachers[idx]['id'],
            'name': teachers[idx]['name'],
            'gender': teachers[idx].get('gender', ''),
            'phone': teachers[idx].get('phone', ''),
            'department': teachers[idx].get('department', ''),
            'id_card': teachers[idx].get('id_card', ''),
        })

    return jsonify({
        'exam_type_id': exam_type_id,
        'exam_name': exam['name'],
        'current_position': current_roll,
        'total_teachers': total,
        'candidates': candidates,
    })


@app.route('/api/schedule/confirm', methods=['POST'])
def confirm_schedule():
    """
    确认最终监考名单，更新轮排位置
    请求参数: {
        exam_type_id: int,
        exam_name: str,
        schedule: [
            {
                original_id: int,    # 原排到的教师ID
                actual_id: int,      # 实际监考教师ID
                actual_name: str,
                note: str            # "正常排考" / "私事请假(替换)" / "公事/提前报备请假(跳过)"
            }
        ]
    }
    """
    data = load_data()
    exam_type_id = request.json.get('exam_type_id')
    exam_name = request.json.get('exam_name', '')
    schedule = request.json.get('schedule', [])

    if not schedule:
        return jsonify({'error': '监考名单不能为空'}), 400

    # 更新轮排位置
    current = data.get('current_roll', {}).get(str(exam_type_id), 0)
    total = len(data.get('teachers', []))
    new_position = (current + len(schedule)) % total
    data.setdefault('current_roll', {})[str(exam_type_id)] = new_position

    # 记录历史
    history_entry = {
        'id': len(data.get('history', [])) + 1,
        'exam_type_id': exam_type_id,
        'exam_name': exam_name,
        'create_time': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'schedule': schedule,
    }
    data.setdefault('history', []).append(history_entry)
    save_data(data)

    return jsonify({
        'success': True,
        'new_position': new_position,
        'history_id': history_entry['id'],
    })


@app.route('/api/schedule/history', methods=['GET'])
def get_history():
    """获取排考历史"""
    data = load_data()
    exam_type_id = request.args.get('exam_type_id', '')
    history = data.get('history', [])
    if exam_type_id:
        history = [h for h in history if h.get('exam_type_id') == int(exam_type_id)]
    return jsonify(sorted(history, key=lambda h: h.get('create_time', ''), reverse=True))


# ── 轮排位置管理API ─────────────────────────────────────────────


@app.route('/api/roll-position', methods=['GET'])
def get_roll_positions():
    data = load_data()
    positions = data.get('current_roll', {})
    exams = data.get('exams', [])
    result = []
    for e in exams:
        eid = str(e['id'])
        pos = positions.get(eid, 0)
        total = len(data.get('teachers', []))
        result.append({
            'exam_id': e['id'],
            'exam_name': e['name'],
            'current_position': pos,
            'total_teachers': total,
        })
    return jsonify(result)


# ── 导出功能API ────────────────────────────────────────────────


@app.route('/api/export/invigilation-list/<int:history_id>', methods=['GET'])
def export_invigilation_list(history_id):
    """导出监考人员名单（按附件1格式）"""
    data = load_data()
    history = next((h for h in data.get('history', []) if h.get('id') == history_id), None)
    if not history:
        return jsonify({'error': '记录不存在'}), 404

    wb = Workbook()
    ws = wb.active
    ws.title = '监考人员信息表'

    # 样式
    title_font = Font(name='宋体', size=14, bold=True)
    header_font = Font(name='宋体', size=11, bold=True)
    normal_font = Font(name='宋体', size=11)
    center_align = Alignment(horizontal='center', vertical='center')
    thin_border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin'),
    )

    # 标题行
    exam_name = history.get('exam_name', '')
    ws.merge_cells('A1:F1')
    ws['A1'] = f'{exam_name}监考人员信息表'
    ws['A1'].font = title_font
    ws['A1'].alignment = center_align

    # 副标题（时间）
    ws.merge_cells('A2:F2')
    ws['A2'] = f'生成时间：{history.get("create_time", "")}'
    ws['A2'].font = Font(name='宋体', size=10)
    ws['A2'].alignment = Alignment(horizontal='right', vertical='center')

    # 表头
    headers = ['序号', '姓名', '性别', '手机号', '所属院系', '备注']
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=4, column=c, value=h)
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border

    # 数据行
    for r, s in enumerate(history['schedule'], 5):
        teacher = next(
            (t for t in data.get('teachers', []) if t.get('id') == s.get('actual_id')),
            None,
        )
        values = [
            r - 4,
            s.get('actual_name', ''),
            teacher.get('gender', '') if teacher else '',
            teacher.get('phone', '') if teacher else '',
            teacher.get('department', '') if teacher else '',
            s.get('note', ''),
        ]
        for c, v in enumerate(values, 1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.font = normal_font
            cell.alignment = center_align
            cell.border = thin_border

    # 设置列宽
    widths = [6, 12, 6, 15, 25, 20]
    for c, w in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(c)].width = w

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return send_file(output,
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                     as_attachment=True,
                     download_name=f'{exam_name}_监考人员信息表.xlsx')


@app.route('/api/export/student-info/<int:history_id>', methods=['GET'])
def export_student_info(history_id):
    """导出学员信息（按附件2格式，用于培训导入）"""
    data = load_data()
    history = next((h for h in data.get('history', []) if h.get('id') == history_id), None)
    if not history:
        return jsonify({'error': '记录不存在'}), 404

    wb = Workbook()
    ws = wb.active
    ws.title = '学员信息'

    # 说明行
    note_font = Font(name='宋体', size=9, color='FF0000')
    ws.merge_cells('A1:C1')
    ws['A1'] = '特别说明：\n1、请勿改变本表格内任何结构，否则将会导致导入失败；\n2、证件号码为必填项，备注为非必填项。\n3、本excel文件名称可自定义'
    ws['A1'].font = note_font
    ws['A1'].alignment = Alignment(wrap_text=True, vertical='center')
    ws.row_dimensions[1].height = 55

    # 表头
    header_font = Font(name='宋体', size=11, bold=True)
    center_align = Alignment(horizontal='center', vertical='center')
    thin_border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin'),
    )
    headers = ['姓名(必填)', '证件号码(必填)', '备注(非必填)']
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=2, column=c, value=h)
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border

    # 数据
    for r, s in enumerate(history['schedule'], 3):
        teacher = next(
            (t for t in data.get('teachers', []) if t.get('id') == s.get('actual_id')),
            None,
        )
        values = [
            s.get('actual_name', ''),
            teacher.get('id_card', '') if teacher else '',
            s.get('note', ''),
        ]
        for c, v in enumerate(values, 1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.font = Font(name='宋体', size=11)
            cell.alignment = center_align
            cell.border = thin_border

    ws.column_dimensions['A'].width = 15
    ws.column_dimensions['B'].width = 22
    ws.column_dimensions['C'].width = 20

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return send_file(output,
                     mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                     as_attachment=True,
                     download_name=f'{history.get("exam_name", "")}_学员信息导入.xlsx')


@app.route('/api/export/photos/<int:history_id>', methods=['GET'])
def export_photos(history_id):
    """导出监考教师照片ZIP（以身份证号命名）"""
    data = load_data()
    history = next((h for h in data.get('history', []) if h.get('id') == history_id), None)
    if not history:
        return jsonify({'error': '记录不存在'}), 404

    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        added = set()
        for s in history['schedule']:
            teacher = next(
                (t for t in data.get('teachers', []) if t.get('id') == s.get('actual_id')),
                None,
            )
            if not teacher:
                continue
            photo_data = teacher.get('photo', '')
            id_card = teacher.get('id_card', f'unknown_{teacher.get("id")}')

            if not photo_data or id_card in added:
                continue
            added.add(id_card)

            # 处理base64图片
            if photo_data.startswith('data:image'):
                # 提取base64数据和扩展名
                header, b64 = photo_data.split(',', 1)
                ext = 'jpg'
                if 'png' in header:
                    ext = 'png'
                elif 'gif' in header:
                    ext = 'gif'
                try:
                    img_bytes = base64.b64decode(b64)
                    zf.writestr(f'{id_card}.{ext}', img_bytes)
                except Exception:
                    continue

    if zip_buffer.getbuffer().nbytes == 0:
        return jsonify({'error': '没有可导出的照片'}), 404

    zip_buffer.seek(0)
    return send_file(zip_buffer,
                     mimetype='application/zip',
                     as_attachment=True,
                     download_name=f'{history.get("exam_name", "")}_监考教师照片.zip')


@app.route('/api/export/all/<int:history_id>', methods=['GET'])
def export_all(history_id):
    """一键导出所有材料（监考名单+学员信息+照片ZIP打包）"""
    data = load_data()
    history = next((h for h in data.get('history', []) if h.get('id') == history_id), None)
    if not history:
        return jsonify({'error': '记录不存在'}), 404

    zip_buffer = io.BytesIO()
    with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zf:
        # 导出监考名单
        wb1 = _build_invigilation_workbook(data, history)
        buf1 = io.BytesIO()
        wb1.save(buf1)
        buf1.seek(0)
        zf.writestr(f'{history.get("exam_name", "")}_监考人员信息表.xlsx', buf1.read())

        # 导出学员信息
        wb2 = _build_student_workbook(data, history)
        buf2 = io.BytesIO()
        wb2.save(buf2)
        buf2.seek(0)
        zf.writestr(f'{history.get("exam_name", "")}_学员信息导入.xlsx', buf2.read())

        # 导出照片
        added = set()
        for s in history['schedule']:
            teacher = next(
                (t for t in data.get('teachers', []) if t.get('id') == s.get('actual_id')),
                None,
            )
            if not teacher:
                continue
            photo_data = teacher.get('photo', '')
            id_card = teacher.get('id_card', f'unknown_{teacher.get("id")}')
            if not photo_data or id_card in added:
                continue
            added.add(id_card)
            if photo_data.startswith('data:image'):
                header, b64 = photo_data.split(',', 1)
                ext = 'png' if 'png' in header else 'jpg'
                try:
                    img_bytes = base64.b64decode(b64)
                    zf.writestr(f'照片/{id_card}.{ext}', img_bytes)
                except Exception:
                    continue

    zip_buffer.seek(0)
    return send_file(zip_buffer,
                     mimetype='application/zip',
                     as_attachment=True,
                     download_name=f'{history.get("exam_name", "")}_全套申报材料.zip')


def _build_invigilation_workbook(data, history):
    """构建监考名单工作簿"""
    wb = Workbook()
    ws = wb.active
    ws.title = '监考人员信息表'
    title_font = Font(name='宋体', size=14, bold=True)
    header_font = Font(name='宋体', size=11, bold=True)
    normal_font = Font(name='宋体', size=11)
    center_align = Alignment(horizontal='center', vertical='center')
    thin_border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin'),
    )
    ws.merge_cells('A1:F1')
    ws['A1'] = f'{history.get("exam_name", "")}监考人员信息表'
    ws['A1'].font = title_font
    ws['A1'].alignment = center_align
    ws.merge_cells('A2:F2')
    ws['A2'] = f'生成时间：{history.get("create_time", "")}'
    ws['A2'].font = Font(name='宋体', size=10)
    ws['A2'].alignment = Alignment(horizontal='right', vertical='center')
    headers = ['序号', '姓名', '性别', '手机号', '所属院系', '备注']
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=4, column=c, value=h)
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border
    for r, s in enumerate(history['schedule'], 5):
        teacher = next((t for t in data.get('teachers', []) if t.get('id') == s.get('actual_id')), None)
        values = [r - 4, s.get('actual_name', ''),
                  teacher.get('gender', '') if teacher else '',
                  teacher.get('phone', '') if teacher else '',
                  teacher.get('department', '') if teacher else '',
                  s.get('note', '')]
        for c, v in enumerate(values, 1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.font = normal_font
            cell.alignment = center_align
            cell.border = thin_border
    for c, w in enumerate([6, 12, 6, 15, 25, 20], 1):
        ws.column_dimensions[get_column_letter(c)].width = w
    return wb


def _build_student_workbook(data, history):
    """构建学员信息工作簿"""
    wb = Workbook()
    ws = wb.active
    ws.title = '学员信息'
    note_font = Font(name='宋体', size=9, color='FF0000')
    ws.merge_cells('A1:C1')
    ws['A1'] = '特别说明：\n1、请勿改变本表格内任何结构，否则将会导致导入失败；\n2、证件号码为必填项，备注为非必填项。\n3、本excel文件名称可自定义'
    ws['A1'].font = note_font
    ws['A1'].alignment = Alignment(wrap_text=True, vertical='center')
    ws.row_dimensions[1].height = 55
    header_font = Font(name='宋体', size=11, bold=True)
    center_align = Alignment(horizontal='center', vertical='center')
    thin_border = Border(left=Side(style='thin'), right=Side(style='thin'),
                         top=Side(style='thin'), bottom=Side(style='thin'))
    headers = ['姓名(必填)', '证件号码(必填)', '备注(非必填)']
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=2, column=c, value=h)
        cell.font = header_font
        cell.alignment = center_align
        cell.border = thin_border
    for r, s in enumerate(history['schedule'], 3):
        teacher = next((t for t in data.get('teachers', []) if t.get('id') == s.get('actual_id')), None)
        values = [s.get('actual_name', ''),
                  teacher.get('id_card', '') if teacher else '',
                  s.get('note', '')]
        for c, v in enumerate(values, 1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.font = Font(name='宋体', size=11)
            cell.alignment = center_align
            cell.border = thin_border
    ws.column_dimensions['A'].width = 15
    ws.column_dimensions['B'].width = 22
    ws.column_dimensions['C'].width = 20
    return wb


# ── 获取院系列表 ───────────────────────────────────────────────


@app.route('/api/departments', methods=['GET'])
def get_departments():
    data = load_data()
    departments = list(set(t.get('department', '') for t in data.get('teachers', []) if t.get('department')))
    departments.sort()
    return jsonify(departments)


# ── 启动 ─────────────────────────────────────────────────────


if __name__ == '__main__':
    app.run(debug=True, port=5000)
