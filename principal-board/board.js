/* 轮值校长履职看板 · 本地迁移版 */
(function () {
  'use strict';

  const SHARE = !!window.BOARD_SHARE_MODE;
  const STORE_OV = 'pb_overrides_v1';
  const STORE_MONTHLY = 'pb_monthly_local_v1';
  const LEVEL_LABELS = ['未达到基本要求', '部分达到要求', '符合基本要求', '表现突出', '显著超出预期'];
  const DIM_LABELS = ['会议引导力', '管理洞察力', '建议与推动力', '决策与判断', '协调与闭环', '风险与责任意识'];

  let DB = { meetings: [], principalEvals: [], monthlyCards: [] };
  let currentMeetingId = null;

  // ---------- 工具 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) { return (s == null ? '' : String(s)).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function fmt(v) { return (v == null || isNaN(v)) ? '—' : (Math.round(v * 10) / 10).toFixed(1); }
  function avg(arr) { const a = arr.filter(v => v != null && !isNaN(v)); return a.length ? a.reduce((s, v) => s + (+v), 0) / a.length : null; }
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 1800); }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // ---------- 本地修改 ----------
  function loadJSON(key, def) { try { return JSON.parse(localStorage.getItem(key)) || def; } catch (e) { return def; } }
  function saveJSON(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  function overrides() { return loadJSON(STORE_OV, {}); }
  function localMonthly() { return loadJSON(STORE_MONTHLY, []); }
  function setOverride(id, o) { const all = overrides(); if (o) all[String(id)] = o; else delete all[String(id)]; saveJSON(STORE_OV, all); }
  function setLocalMonthly(rec) {
    const all = localMonthly().filter(r => !(r.principal === rec.principal && r.startDate === rec.startDate));
    all.push(rec); saveJSON(STORE_MONTHLY, all);
  }

  // ---------- 数据 ----------
  function effective(m) {
    const ov = SHARE ? m.manualOverride : (overrides()[String(m.id)] || m.manualOverride);
    if (ov) {
      return { guide: +ov.guide, insight: +ov.insight, push: +ov.push, score: +ov.score,
        source: 'override', confidence: 'manual', review: false, override: ov };
    }
    return { guide: m.guide == null ? null : +m.guide, insight: m.insight == null ? null : +m.insight,
      push: m.push == null ? null : +m.push, score: m.score == null ? null : +m.score,
      source: m.auto ? 'auto' : 'manual', confidence: (m.auto && m.auto.dataQuality && m.auto.dataQuality.confidence) || '',
      review: !!(m.auto && m.auto.dataQuality && m.auto.dataQuality.needsReview), override: null };
  }
  function meetingScore(m) { const e = effective(m); return e.score != null ? e.score : avg([e.guide, e.insight, e.push]); }
  function meetingsSorted() { return DB.meetings.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')); }
  function allMonthly() {
    const map = new Map();
    DB.principalEvals.forEach(r => map.set(r.principal + '|' + r.startDate, Object.assign({ source: 'manual' }, r)));
    if (!SHARE) localMonthly().forEach(r => map.set(r.principal + '|' + r.startDate, Object.assign({ source: 'local' }, r)));
    return Array.from(map.values()).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  }
  function monthlyFor(p) { return allMonthly().filter(r => r.principal === p); }
  function monthlyAvg(p) { return avg(monthlyFor(p).map(r => r.score)); }
  function effectiveMonthly(r) {
    if (SHARE) return r;
    const ov = localMonthly().find(x => x.principal === r.principal && x.startDate === r.startDate);
    return ov || r;
  }

  // ---------- 评分展示 ----------
  function band(v) { if (v == null || isNaN(v)) return { cls: '', txt: '待录入' }; if (v >= 4.5) return { cls: 'band-exc', txt: '优秀' }; if (v >= 3.5) return { cls: 'band-good', txt: '良好' }; if (v >= 3) return { cls: 'band-ok', txt: '达标' }; return { cls: 'band-low', txt: '待提升' }; }
  function sourceBadge(e) {
    if (e.source === 'override') return '<span class="badge-src tag-override">人工覆盖</span>';
    if (e.source === 'auto') return '<span class="badge-src tag-auto">自动' + (e.confidence ? ' · ' + ({ high: '高', medium: '中', low: '低' }[e.confidence] || '') : '') + '</span>';
    return '<span class="badge-src tag-manual">历史人工</span>';
  }

  // ---------- 雷达 ----------
  function radarSvg(dims) {
    const W = 400, H = 280, R = 58, cx = W / 2, cy = H / 2;
    const angle = i => -Math.PI / 2 + i * Math.PI / 3;
    const pt = (v, i) => { const a = angle(i); return [cx + R * (v / 5) * Math.cos(a), cy + R * (v / 5) * Math.sin(a)]; };
    let grid = '';
    for (let level = 1; level <= 5; level++) {
      const pts = [0, 1, 2, 3, 4, 5].map(i => pt(level, i).join(',')).join(' ');
      grid += '<polygon points="' + pts + '" fill="none" stroke="#e1e7e3" stroke-width="1"/>';
    }
    [0, 1, 2, 3, 4, 5].forEach(i => { const [x, y] = pt(5, i); grid += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x + '" y2="' + y + '" stroke="#e1e7e3" stroke-width="1"/>'; });
    const dataPts = [0, 1, 2, 3, 4, 5].map(i => pt(dims[i] || 0, i).join(',')).join(' ');
    const dataPoly = '<polygon points="' + dataPts + '" fill="rgba(200,240,75,0.35)" stroke="#004844" stroke-width="2"/>';
    const dots = [0, 1, 2, 3, 4, 5].map(i => { const [x, y] = pt(dims[i] || 0, i); return '<circle cx="' + x + '" cy="' + y + '" r="4" fill="#004844"/>'; }).join('');
    const labelPts = [0, 1, 2, 3, 4, 5].map(i => {
      const a = angle(i), lr = 92, x = cx + lr * Math.cos(a), y = cy + lr * Math.sin(a);
      const anchor = Math.abs(a) > Math.PI / 2 ? 'end' : Math.abs(a) < Math.PI / 2 ? 'start' : 'middle';
      return '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" font-size="15" fill="#5d6b65" font-weight="700" dominant-baseline="middle">' + DIM_LABELS[i] + '<tspan x="' + x + '" dy="19" fill="#004844" font-weight="900" font-size="17">' + (dims[i] || 0).toFixed(1) + '</tspan></text>';
    }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="pd-radar-svg">' + grid + dataPoly + dots + labelPts + '</svg>';
  }

  function radarAnalysis(dims) {
    const idx = dims.map((v, i) => ({ v, i })).filter(x => x.v > 0);
    if (!idx.length) return '暂无可分析的评分数据。';
    const avgAll = idx.reduce((s, x) => s + x.v, 0) / idx.length;
    const minIdx = idx.reduce((a, b) => (b.v < a.v ? b : a)).i;
    const maxIdx = idx.reduce((a, b) => (b.v > a.v ? b : a)).i;
    const grade = v => v >= 4.5 ? '显著超出预期' : v >= 3.5 ? '突出' : v >= 3 ? '符合基本要求' : v >= 2 ? '部分达到要求' : '未达到基本要求';
    const overall = avgAll >= 4.5 ? '优秀' : avgAll >= 3.5 ? '良好' : avgAll >= 3 ? '达到基本要求' : avgAll >= 2 ? '部分达到要求' : '有待系统提升';
    const unrated = dims.map((v, i) => v > 0 ? null : DIM_LABELS[i]).filter(Boolean);
    return '综合管理能力表现' + overall + '，' + DIM_LABELS[maxIdx] + '表现' + grade(dims[maxIdx]) + '，' + DIM_LABELS[minIdx] + '处于' + grade(dims[minIdx]) + '水平，建议结合历次记录持续强化短板维度。' + (unrated.length ? '（' + unrated.join('、') + '未评，暂不计入分析）' : '');
  }

  // ---------- 首页 ----------
  function renderHome() {
    const ms = DB.meetings;
    const autoCount = ms.filter(m => m.auto).length;
    $('home_meeting_status').innerHTML = '已记录 <span class="em">' + ms.length + '</span> 条校办会会议 · 自动评分 <span class="em">' + autoCount + '</span> 条';
    $('home_monthly_status').innerHTML = '已记录 <span class="em">' + allMonthly().length + '</span> 个轮值周期';
    renderDashboard();
  }

  function renderDashboard() {
    const principals = Array.from(new Set(DB.meetings.map(m => m.principal).filter(Boolean))).sort();
    const box = $('principal_dashboard');
    if (!principals.length) { box.innerHTML = '<div class="pd-empty">暂无轮值校长会议数据。</div>'; return; }
    let h = '<div class="pd-title">轮值校长个人得分看板</div><div class="pd-grid">';
    principals.forEach(name => {
      const ms = DB.meetings.filter(m => m.principal === name).sort((a, b) => (a.date || '').localeCompare(b.date || '')).reverse();
      const n = ms.length;
      const meetingAvg = avg(ms.map(meetingScore));
      const dimsM = [0, 1, 2].map(i => avg(ms.map(m => { const e = effective(m); return [e.guide, e.insight, e.push][i]; })) || 0);
      const monthlies = monthlyFor(name);
      const mAvg = monthlyAvg(name);
      const dimsMon = [0, 1, 2].map(i => avg(monthlies.map(r => { const x = effectiveMonthly(r); return [x.judge, x.coord, x.risk][i]; })) || 0);
      const overall = mAvg != null ? Math.round((0.6 * (meetingAvg || 0) + 0.4 * mAvg) * 10) / 10 : meetingAvg;
      const datesHtml = ms.map(m => {
        const e = effective(m);
        return '<span class="pd-date-chip" onclick="openMeetingDetail(\'' + m.id + '\')">' + esc(m.date) + '<em class="pd-score-mini">' + fmt(meetingScore(m)) + '</em></span>';
      }).join('');
      const dims = dimsM.concat(dimsMon);
      h += '<div class="pd-card">' +
        '<div class="pd-left">' +
          '<div class="pd-head"><div class="pd-name" onclick="openPrincipal(' + JSON.stringify(name).replace(/"/g, '&quot;') + ')">' + esc(name) + '</div>' +
          '<div class="pd-total"><span class="big">' + fmt(overall) + '</span><span style="font-size:13px;color:var(--ink-soft);">综合平均分</span></div></div>' +
          '<div class="pd-section">' +
            '<div class="pd-block" onclick="showView(\'meeting\')"><div class="b-name">校办会会议管理</div><div class="b-score">' + fmt(meetingAvg) + '<span class="b-unit">/ 5</span></div></div>' +
            '<div class="pd-block" onclick="showView(\'monthly\')"><div class="b-name">月度轮值管理</div><div class="b-score ' + (mAvg == null ? 'na' : '') + '">' + (mAvg == null ? '—' : fmt(mAvg)) + '<span class="b-unit">/ 5</span></div></div>' +
          '</div>' +
        '</div>' +
        '<div class="pd-radar"><div class="pd-radar-title">六维管理能力雷达</div><div class="pd-radar-wrap" onclick="openRadar(this)" title="点击放大">' + radarSvg(dims) + '</div></div>' +
        '<div class="pd-dates"><div class="dt-title">校办会时间（点击查阅）</div><div class="pd-date-list">' + datesHtml + '</div>' +
        '<div class="pd-analysis">' + esc(radarAnalysis(dims)) + '</div>' +
        '<div class="meta" style="font-size:11.5px;color:var(--ink-soft);margin-top:6px;">会议 ' + n + ' 次 · 月度 ' + monthlies.length + ' 个周期' + (mAvg == null ? ' · 月度未评，综合仅按会议分' : '') + '</div>' +
        '</div></div>';
    });
    h += '</div>';
    box.innerHTML = h;
  }

  // ---------- 会议列表 ----------
  function renderMeetingList() {
    const p = $('filter_principal').value;
    const src = $('filter_source').value;
    let ms = meetingsSorted();
    if (p) ms = ms.filter(m => m.principal === p);
    if (src === 'auto') ms = ms.filter(m => effective(m).source === 'auto');
    if (src === 'manual') ms = ms.filter(m => effective(m).source !== 'auto');
    if (src === 'review') ms = ms.filter(m => effective(m).review);

    const all = meetingsSorted();
    $('stat_count').textContent = all.length;
    $('stat_auto').textContent = all.filter(m => m.auto).length;
    $('stat_review').textContent = all.filter(m => effective(m).review).length;
    $('stat_avg').textContent = fmt(avg(all.map(meetingScore)));

    const tb = $('meeting_tbody');
    if (!ms.length) { tb.innerHTML = '<tr><td colspan="7"><div class="empty-box">没有符合条件的记录</div></td></tr>'; return; }
    tb.innerHTML = ms.map(m => {
      const e = effective(m);
      return '<tr class="row' + (e.review ? ' needs-review' : '') + '" onclick="openMeetingDetail(\'' + m.id + '\')">' +
        '<td>' + esc(m.date) + '</td><td><b>' + esc(m.principal) + '</b></td>' +
        '<td class="num">' + fmt(e.guide) + '</td><td class="num">' + fmt(e.insight) + '</td><td class="num">' + fmt(e.push) + '</td>' +
        '<td class="total">' + fmt(meetingScore(m)) + '</td><td>' + sourceBadge(e) + (e.review ? ' <span class="badge-src tag-warn">待复核</span>' : '') + '</td></tr>';
    }).join('');
  }

  // ---------- 会议详情 ----------
  function openMeetingDetail(id) {
    currentMeetingId = String(id);
    const m = DB.meetings.find(x => String(x.id) === String(id));
    if (!m) return;
    const e = effective(m);
    const a = m.auto || null;
    const lvl = v => v >= 4.5 ? 5 : v >= 3.5 ? 4 : v >= 3 ? 3 : v >= 2 ? 2 : 1;

    let h = '<div class="auto-head">' +
      (m.meetingTitle ? '<div class="detail-row" style="flex:1"><div class="lbl">会议名称</div><div class="val">' + esc(m.meetingTitle) + '</div></div>' : '') +
      '<div class="detail-row" style="flex:1"><div class="lbl">会议日期</div><div class="val">' + esc(m.date) + '</div></div>' +
      '<div class="detail-row" style="flex:1"><div class="lbl">轮值校长</div><div class="val">' + esc(m.principal) + '</div></div>' +
      '<div class="detail-row" style="flex:1"><div class="lbl">评分来源</div><div class="val">' + sourceBadge(e) + '</div></div>' +
      '</div>';

    h += '<div class="detail-scores">' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + lvl(e.guide) + '">' + fmt(e.guide) + '</span></div><div class="lbl">引导力</div></div>' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + lvl(e.insight) + '">' + fmt(e.insight) + '</span></div><div class="lbl">洞察力</div></div>' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + lvl(e.push) + '">' + fmt(e.push) + '</span></div><div class="lbl">推动力</div></div>' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + lvl(meetingScore(m)) + '">' + fmt(meetingScore(m)) + '</span></div><div class="lbl">会议表现</div></div>' +
      '</div>';

    if (e.override) {
      h += '<div class="evidence-block"><h4>人工覆盖</h4><div class="meta">理由：' + esc(e.override.reason || '—') + '　·　' + esc(e.override.at || '') + '</div></div>';
    }

    if (m.comment) {
      h += '<div class="evidence-block"><h4>评语</h4><div style="font-size:12.5px;line-height:1.8;">' + esc(m.comment) + '</div></div>';
    }

    if (a) {
      h += '<div class="evidence-block"><h4>自动评分说明</h4>' +
        '<div class="meta">置信度：' + ({ high: '高', medium: '中', low: '低' }[a.dataQuality && a.dataQuality.confidence] || '—') +
        '　·　可归因介入 ' + ((a.indicators && a.indicators.effectiveInterventions) || 0) + ' 次' +
        '　·　追问 ' + ((a.indicators && a.indicators.questions) || 0) + ' 次' +
        '　·　纠偏 ' + ((a.indicators && a.indicators.redirections) || 0) + ' 次' +
        '　·　推动结论 ' + ((a.indicators && a.indicators.conclusionsDriven) || 0) + ' 次' +
        '　·　建议 ' + ((a.indicators && a.indicators.suggestions) || 0) + ' 条，落地 ' + ((a.indicators && a.indicators.suggestionsLanded) || 0) + ' 条</div>' +
        '<ul>' +
        '<li><b>引导力：</b>' + esc(((a.reasons || (a.scores && a.scores.reasons) || {}).guide) || '') + '</li>' +
        '<li><b>洞察力：</b>' + esc(((a.reasons || (a.scores && a.scores.reasons) || {}).insight) || '') + '</li>' +
        '<li><b>推动力：</b>' + esc(((a.reasons || (a.scores && a.scores.reasons) || {}).push) || '') + '</li>' +
        '</ul>' +
        (a.dataQuality && !a.dataQuality.speakerDiarization ? '<div class="meta" style="color:#8a5a00;">提示：本次逐字稿未区分说话人，引导力只统计摘要中明确点名轮值校长的介入；如现场有遗漏，请人工覆盖。</div>' : '') +
        '</div>';
    }

    if (a && a.audioReview) {
      const ar = a.audioReview;
      h += '<div class="evidence-block"><h4>音频复核（待确认）</h4>' +
        '<div class="meta">逐字稿定位到 ' + (ar.candidates || 0) + ' 条孟校候选发言；若确认，建议分 G' + ar.proposed.guide + ' / I' + ar.proposed.insight + ' / P' + ar.proposed.push + ' = ' + fmt(ar.proposedScore) + '。</div>' +
        (SHARE ? '' : '<div class="detail-actions" style="margin-top:6px;"><button class="btn-ghost btn-sm" onclick="openFile(\'' + ar.path + '\')">查看候选清单</button></div>') +
        '</div>';
    }

    if (a && a.evidence) {
      const iv = (a.evidence.interventions || []);
      h += '<div class="evidence-block"><h4>行为证据</h4>' + (iv.length ? '<ul>' + iv.map(x => '<li>〔' + esc(x.section || '') + '〕' + esc(x.text) + '<div class="meta">' + esc((x.verbs || []).join('、')) + (x.is_question ? ' · 提问' : '') + (x.is_redirect ? ' · 纠偏' : '') + (x.is_conclusion ? ' · 结论' : '') + '</div></li>').join('') + '</ul>' : '<div class="meta">摘要中没有明确归因于轮值校长的介入句。按标准，未记录的介入不计分。</div>');
      const hints = (a.evidence.leaderHints || []);
      if (hints.length) {
        h += '<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--line);"><div class="meta" style="color:#8a5a00;font-weight:700;">摘要中未点名的发言（未计入轮值校长得分）</div><ul>' + hints.map(x => '<li>' + esc(x.text) + '<div class="meta">〔' + esc(x.section || '') + '〕' + (x.speaker ? '已确认：' + esc(x.speaker) + (x.department ? '（' + esc(x.department) + '）' : '') + '，非轮值校长。' : '未点名；请核对是否轮值校长，如有遗漏可人工覆盖。') + '</div></li>').join('') + '</ul></div>';
      }
      h += '</div>';
    }

    if (m.viewpoint || (a && a.viewpoint)) {
      h += '<div class="evidence-block"><h4>轮值校长观点</h4><div style="font-size:12.5px;line-height:1.8;white-space:pre-wrap;">' + esc((m.viewpoint || a.viewpoint || '').split('；').filter(Boolean).join('\n')) + '</div></div>';
    }

    if (a && a.evidence && (a.evidence.suggestions || []).length) {
      h += '<div class="evidence-block"><h4>建议与落地</h4><ul>' + a.evidence.suggestions.map(s => {
        const hit = (a.evidence.landed || []).find(x => x.suggestion === s);
        const landing = hit ? hit.matches.map(x => x.task.topic || x.task.action || '').join('；') : '未匹配到任务';
        return '<li>' + esc(s) + '<div class="meta">落地：' + esc(landing) + '</div></li>';
      }).join('') + '</ul></div>';
    }

    h += SHARE ? '' : ('<div class="detail-actions">' +
      '<button class="btn-ghost btn-sm" onclick="toggleOverride()">人工覆盖 / 修改</button>' +
      (a && a.runDir ? '<button class="btn-ghost btn-sm" onclick="openFile(\'' + a.runDir + '/evidence.md\')">查看完整证据</button>' : '') +
      '</div>' +
      '<div id="override_box" style="display:none;margin-top:12px;" class="evidence-block">' +
      '<h4>人工覆盖本次评分</h4>' +
      '<div class="meta">覆盖会同时保留自动分，雷达图改用你填的分数。请写一句理由。</div>' +
      ['guide', 'insight', 'push'].map((k, i) => '<div class="dim-row"><span class="dim-name">' + ['会议引导力', '管理洞察力', '建议与推动力'][i] + '</span><select id="ov_' + k + '">' + [1, 2, 3, 4, 5].map(v => '<option value="' + v + '"' + ((+e[k] === v) ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></div>').join('') +
      '<textarea class="reason-input" id="ov_reason" placeholder="覆盖理由，例如：现场多次打断并拉回议题，摘要未记录"></textarea>' +
      '<div class="detail-actions" style="margin-top:8px;">' +
      '<button class="btn-ghost btn-sm" onclick="resetOverride()">恢复自动分</button>' +
      '<button class="btn-lime btn-sm" onclick="saveOverride()">保存覆盖</button>' +
      '</div></div>');

    $('detail_title').textContent = m.meetingTitle || '校办会会议详情';
    $('detail_body').innerHTML = h;
    $('detail_mask').classList.add('show');
  }

  function toggleOverride() { const b = $('override_box'); if (b) b.style.display = b.style.display === 'none' ? 'block' : 'none'; }
  function saveOverride() {
    const m = DB.meetings.find(x => String(x.id) === currentMeetingId); if (!m) return;
    const reason = ($('ov_reason').value || '').trim();
    if (!reason) { toast('请填写覆盖理由'); return; }
    const g = +$('ov_guide').value, i = +$('ov_insight').value, p = +$('ov_push').value;
    setOverride(currentMeetingId, { guide: g, insight: i, push: p, score: Math.round((g + i + p) / 3 * 10) / 10, reason: reason, at: today() });
    toast('已保存人工覆盖');
    openMeetingDetail(currentMeetingId); renderHome(); renderMeetingList();
  }
  function resetOverride() { setOverride(currentMeetingId, null); toast('已恢复自动分'); openMeetingDetail(currentMeetingId); renderHome(); renderMeetingList(); }

  function openPrincipal(name) {
    const ms = meetingsSorted().filter(m => m.principal === name);
    let h = '<div class="detail-row"><div class="lbl">轮值校长</div><div class="val">' + esc(name) + '</div></div><div class="detail-block"><div class="lbl">校办会记录</div>';
    h += ms.length ? ms.map(m => '<div class="pd-date-row" onclick="openMeetingDetail(\'' + m.id + '\')"><span>' + esc(m.date) + '</span><span class="pd-score-mini">' + fmt(meetingScore(m)) + '</span></div>').join('') : '<div class="detail-empty">暂无记录</div>';
    h += '</div>';
    $('detail_title').textContent = '轮值校长综合详情';
    $('detail_body').innerHTML = h;
    $('detail_mask').classList.add('show');
  }

  function openRadar(el) {
    const svg = el.querySelector('svg'); if (!svg) return;
    $('detail_title').textContent = '六维管理能力雷达（放大）';
    $('detail_body').innerHTML = '<div class="radar-zoom-body" style="text-align:center;">' + svg.outerHTML + '</div>';
    $('detail_mask').classList.add('show');
  }
  function closeDetail() { $('detail_mask').classList.remove('show'); }

  // ---------- 月度 ----------
  function renderMonthlyList() {
    const p = $('filter_monthly').value;
    let rows = allMonthly();
    if (p) rows = rows.filter(r => r.principal === p);
    const tb = $('monthly_tbody');
    if (!rows.length) { tb.innerHTML = '<tr><td colspan="7"><div class="empty-box">' + (SHARE ? '暂无月度记录。' : '暂无月度记录，点右上角「录入 / 更新月度评分」。') + '</div></td></tr>'; return; }
    tb.innerHTML = rows.map(r => {
      const x = effectiveMonthly(r);
      const period = (x.startDate || '—') + (x.endDate ? ' 至 ' + x.endDate : '');
      const src = x.source === 'local' ? '<span class="badge-src tag-override">本机录入</span>' : '<span class="badge-src tag-manual">历史人工</span>';
      const click = SHARE ? 'openMonthlyReadonly(' : 'openMonthlyForm(';
      return '<tr class="row" onclick="' + click + JSON.stringify(x.principal).replace(/"/g, '&quot;') + ',' + JSON.stringify(x.startDate || '').replace(/"/g, '&quot;') + ')">' +
        '<td>' + esc(period) + '</td><td><b>' + esc(x.principal) + '</b></td>' +
        '<td class="num">' + fmt(x.judge) + '</td><td class="num">' + fmt(x.coord) + '</td><td class="num">' + fmt(x.risk) + '</td>' +
        '<td class="total">' + fmt(x.score != null ? x.score : avg([x.judge, x.coord, x.risk])) + '</td><td>' + src + '</td></tr>';
    }).join('');
  }

  function openMonthlyReadonly(principal, startDate) {
    const r = allMonthly().find(x => x.principal === principal && x.startDate === startDate);
    if (!r) return;
    const x = effectiveMonthly(r);
    const period = (x.startDate || '—') + (x.endDate ? ' 至 ' + x.endDate : '');
    let h = '<div class="detail-row"><div class="lbl">轮值校长</div><div class="val">' + esc(x.principal) + '</div></div>' +
      '<div class="detail-row"><div class="lbl">轮值周期</div><div class="val">' + esc(period) + '</div></div>' +
      '<div class="detail-scores">' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + Math.min(5, Math.max(1, Math.round(x.judge || 0))) + '">' + fmt(x.judge) + '</span></div><div class="lbl">决策与判断</div></div>' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + Math.min(5, Math.max(1, Math.round(x.coord || 0))) + '">' + fmt(x.coord) + '</span></div><div class="lbl">协调与闭环</div></div>' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + Math.min(5, Math.max(1, Math.round(x.risk || 0))) + '">' + fmt(x.risk) + '</span></div><div class="lbl">风险与责任</div></div>' +
      '<div class="detail-score-box"><div class="num"><span class="pill p' + Math.min(5, Math.max(1, Math.round(x.score || 0))) + '">' + fmt(x.score != null ? x.score : avg([x.judge, x.coord, x.risk])) + '</span></div><div class="lbl">月度综合</div></div>' +
      '</div>';
    if (x.comment) h += '<div class="evidence-block"><h4>综合评语</h4><div style="font-size:12.5px;line-height:1.8;">' + esc(x.comment) + '</div></div>';
    if (x.focus) h += '<div class="evidence-block"><h4>重点表现 / 改进点</h4><div style="font-size:12.5px;line-height:1.8;">' + esc(x.focus) + '</div></div>';
    if (x.importantMatters && x.importantMatters.length) {
      h += '<div class="evidence-block"><h4>重要事项记录</h4><ul>' + x.importantMatters.map(m => '<li>' + esc([m.date, m.title].filter(Boolean).join(' · ')) + (m.desc ? '<div class="meta">' + esc(m.desc) + '</div>' : '') + '</li>').join('') + '</ul></div>';
    }
    $('detail_title').textContent = '月度轮值记录（查阅）';
    $('detail_body').innerHTML = h;
    $('detail_mask').classList.add('show');
  }

  function openMonthlyForm(principal, startDate) {
    principal = principal || '';
    startDate = startDate || '';
    const existing = allMonthly().find(r => r.principal === principal && r.startDate === startDate);
    const x = existing ? effectiveMonthly(existing) : { principal: principal, startDate: startDate, endDate: '', judge: '', coord: '', risk: '', comment: '', focus: '' };
    const principals = Array.from(new Set(DB.meetings.map(m => m.principal).filter(Boolean))).sort();
    const sel = (id, val) => '<select id="' + id + '">' + ['', 1, 2, 3, 4, 5].map(v => '<option value="' + v + '"' + (String(val) === String(v) ? ' selected' : '') + '>' + (v === '' ? '—' : v) + '</option>').join('') + '</select>';
    const h = '<div class="grid g2">' +
      '<div><label class="fld">轮值校长</label><input type="text" id="mf_principal" list="mf_list" value="' + esc(x.principal) + '"><datalist id="mf_list">' + principals.map(p => '<option value="' + esc(p) + '">').join('') + '</datalist></div>' +
      '<div><label class="fld">填报人</label><input type="text" id="mf_name" value="' + esc(x.peName || '陈琳') + '"></div>' +
      '<div><label class="fld">轮值周期（起始）</label><input type="date" id="mf_start" value="' + esc(x.startDate || '') + '"></div>' +
      '<div><label class="fld">轮值周期（结束）</label><input type="date" id="mf_end" value="' + esc(x.endDate || '') + '"></div>' +
      '</div>' +
      '<div class="section-title" style="margin-top:16px;">三维度评分（1–5）</div>' +
      '<div class="dim-row"><span class="dim-name">决策与判断</span>' + sel('mf_judge', x.judge) + '<span class="meta">判断轻重缓急、及时决策、超权限及时上报</span></div>' +
      '<div class="dim-row"><span class="dim-name">协调与闭环</span>' + sel('mf_coord', x.coord) + '<span class="meta">明确责任、协调资源、跟进到结果</span></div>' +
      '<div class="dim-row"><span class="dim-name">风险与责任意识</span>' + sel('mf_risk', x.risk) + '<span class="meta">识别安全/舆情/接待风险并妥善处置</span></div>' +
      '<div class="grid g2" style="margin-top:10px;"><div><label class="fld">综合评语</label><textarea id="mf_comment" rows="2">' + esc(x.comment || '') + '</textarea></div>' +
      '<div><label class="fld">重点表现 / 改进点</label><textarea id="mf_focus" rows="2">' + esc(x.focus || '') + '</textarea></div></div>' +
      '<div class="note-box">评分依据：每维至少写清一件具体事项（哪件事、什么时间、怎么处理、结果如何）。没有事项支撑的维度最高 3 分。</div>' +
      '<div class="detail-actions"><button class="btn-lime" onclick="saveMonthlyLocal()">保存月度评分</button></div>';
    $('detail_title').textContent = '录入 / 更新月度评分';
    $('detail_body').innerHTML = h;
    $('detail_mask').classList.add('show');
  }

  function saveMonthlyLocal() {
    const p = $('mf_principal').value.trim();
    const s = $('mf_start').value;
    const j = $('mf_judge').value, c = $('mf_coord').value, r = $('mf_risk').value;
    if (!p || !s) { toast('请填写轮值校长与周期起始'); return; }
    if (!j || !c || !r) { toast('请完成三维度评分'); return; }
    const rec = {
      principal: p, startDate: s, endDate: $('mf_end').value,
      peName: $('mf_name').value.trim(), judge: +j, coord: +c, risk: +r,
      score: Math.round(((+j) + (+c) + (+r)) / 3 * 10) / 10,
      comment: $('mf_comment').value.trim(), focus: $('mf_focus').value.trim(),
      source: 'local', savedAt: today()
    };
    setLocalMonthly(rec);
    toast('月度评分已保存在本机');
    closeDetail(); renderHome(); renderMonthlyList();
  }

  // ---------- 导出 ----------
  function exportLocal() {
    const data = { exportedAt: new Date().toISOString(), overrides: overrides(), monthly: localMonthly() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '看板本地修改-' + today() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    toast('已导出本地修改');
  }

  // ---------- 视图 ----------
  function showView(v) {
    ['home', 'meeting', 'monthly', 'standards'].forEach(id => $('view-' + id).classList.toggle('hidden', id !== v));
    if (v === 'home') renderHome();
    if (v === 'meeting') renderMeetingList();
    if (v === 'monthly') renderMonthlyList();
    window.scrollTo(0, 0);
  }
  function showStd(tab) {
    $('std-auto').classList.toggle('hidden', tab !== 'auto');
    $('std-manual').classList.toggle('hidden', tab !== 'manual');
    $('tab_auto').classList.toggle('on', tab === 'auto');
    $('tab_manual').classList.toggle('on', tab === 'manual');
  }
  function openFile(p) {
    if (SHARE) { toast('分享版仅展示看板内容'); return; }
    window.open(p, '_blank');
  }
  function openNote() {
    if (SHARE) {
      const b = $('note_body');
      if (b) b.innerHTML = '<div class="detail-block"><div class="lbl">数据来源</div><div class="val">本页为轮值校长履职看板的分享查阅版。数据由工作助手每周校办会后自动评分并更新；会议分数含自动评分依据，月度分数由陈琳人工评定。</div></div>' +
        '<div class="detail-block"><div class="lbl">查看方式</div><div class="val">点击首页「校办会会议管理」或「月度轮值管理」进入；点击任意会议可查看三维得分与评分依据。本页为只读，不提供录入或修改。</div></div>';
    }
    $('note_mask').classList.add('show');
  }
  function closeNote() { $('note_mask').classList.remove('show'); }

  // ---------- 初始化 ----------
  function fillFilters() {
    const principals = Array.from(new Set(DB.meetings.map(m => m.principal).filter(Boolean))).sort();
    const opts = '<option value="">全部</option>' + principals.map(p => '<option value="' + esc(p) + '">' + esc(p) + '</option>').join('');
    $('filter_principal').innerHTML = opts;
    $('filter_monthly').innerHTML = opts;
  }

  function init() {
    if (SHARE) {
      document.querySelectorAll('.local-only').forEach(el => { el.style.display = 'none'; });
      const tag = document.querySelector('.admin-tag');
      if (tag) tag.textContent = '分享查阅版';
    }
    fillFilters();
    renderHome();
    renderMeetingList();
    renderMonthlyList();
    const h = location.hash || '';
    if (h.indexOf('#meeting') === 0) {
      showView('meeting');
      const id = h.split('/')[1];
      if (id) openMeetingDetail(id);
    } else if (h.indexOf('#monthly') === 0) {
      showView('monthly');
    } else if (h.indexOf('#standards') === 0) {
      showView('standards');
      showStd(h.indexOf('manual') > -1 ? 'manual' : 'auto');
    } else {
      showView('home');
    }
  }

  window.showView = showView; window.showStd = showStd; window.openMeetingDetail = openMeetingDetail;
  window.closeDetail = closeDetail; window.toggleOverride = toggleOverride; window.saveOverride = saveOverride;
  window.resetOverride = resetOverride; window.openPrincipal = openPrincipal; window.openRadar = openRadar;
  window.openMonthlyForm = openMonthlyForm; window.openMonthlyReadonly = openMonthlyReadonly;
  window.saveMonthlyLocal = saveMonthlyLocal; window.exportLocal = exportLocal;
  window.openNote = openNote; window.closeNote = closeNote; window.openFile = openFile;
  window.renderMeetingList = renderMeetingList; window.renderMonthlyList = renderMonthlyList;

  function startBoard(data) {
    DB = copy(data);
    init();
  }
  window.__startBoard = startBoard;

  if (window.BOARD_DEFERRED) {
    // 分享版：等解密完成后再调用 window.__startBoard(data)
  } else if (window.BOARD_DATA) {
    startBoard(window.BOARD_DATA);
  } else {
    fetch('../data/records.json').then(r => r.json()).then(startBoard)
      .catch(() => { document.body.innerHTML = '<div style="padding:40px;font-family:sans-serif;">数据加载失败：请确认 data/data.js 或 data/records.json 存在。</div>'; });
  }
})();
