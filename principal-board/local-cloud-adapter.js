/* 本地数据适配层：模拟原看板的 cloud.database / cloud.auth / cloud.chat 接口。
   读：window.BOARD_DATA（data.js）；写：localStorage（导出后由工作助手合并）。 */
(function () {
  'use strict';

  const SHARE = !!window.BOARD_SHARE_MODE;
  const LOCAL_KEY = 'pb_local_db_v3';
  let LOCAL_DB = null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function baseVersion() { return (window.BOARD_DATA && window.BOARD_DATA.updatedAt) || ''; }
  function baseDB() {
    const b = window.BOARD_DATA || { meetings: [], principalEvals: [], monthlyCards: [] };
    return clone(b);
  }
  function loadDB() {
    if (LOCAL_DB) return LOCAL_DB;
    const base = baseDB();
    let edits = null;
    try { edits = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); } catch (e) {}
    if (edits && edits.baseVersion === baseVersion()) {
      ['meetings', 'principalEvals', 'monthlyCards'].forEach(function (k) {
        const map = new Map((base[k] || []).map(function (x) { return [String(x.id), x]; }));
        (edits[k] || []).forEach(function (x) { map.set(String(x.id), x); });
        (edits['deleted_' + k] || []).forEach(function (id) { map.delete(String(id)); });
        base[k] = Array.from(map.values());
      });
    }
    LOCAL_DB = base;
    return LOCAL_DB;
  }
  function saveDB() {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({
        baseVersion: baseVersion(),
        meetings: LOCAL_DB.meetings,
        principalEvals: LOCAL_DB.principalEvals,
        monthlyCards: LOCAL_DB.monthlyCards
      }));
    } catch (e) {}
    // 通过本地服务器打开时，写回 data/records.json；file:// 下仍只存浏览器
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        fetch('/api/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            meetings: LOCAL_DB.meetings,
            principalEvals: LOCAL_DB.principalEvals,
            monthlyCards: LOCAL_DB.monthlyCards
          })
        }).catch(function () {});
      } catch (e) {}
    }
  }
  function eff(m) { return m.manualOverride || m; }
  function toMeetingRow(m) {
    const e = eff(m);
    return {
      id: m.id, date: m.date, principal: m.principal || '', evaluator: m.evaluator || '',
      guide: e.guide, insight: e.insight, push: e.push, score: e.score,
      comment: m.comment || '', viewpoint: m.viewpoint || '',
      auto: m.auto || null, manualOverride: m.manualOverride || null,
      meetingTitle: m.meetingTitle || ''
    };
  }
  function toEvalRow(r) {
    return {
      id: r.id, principal: r.principal || '',
      start_date: r.startDate || r.start_date, end_date: r.endDate || r.end_date,
      pe_name: r.peName || r.pe_name || '', judge: r.judge, coord: r.coord, risk: r.risk,
      score: r.score, comment: r.comment || '', focus: r.focus || '',
      key_matters: r.keyMatters || r.key_matters || '',
      key_decisions: r.keyDecisions || r.key_decisions || '',
      work_results: r.workResults || r.work_results || ''
    };
  }
  function toCardRow(r) {
    return {
      id: r.id, principal: r.principal || '',
      start_date: r.startDate || r.start_date, end_date: r.endDate || r.end_date,
      highlights: r.highlights || '', improve: r.improve || '', next: r.next || '',
      meeting_manual: r.meetingManual, mgmt_manual: r.mgmtManual
    };
  }

  window._SHARE_MODE = SHARE;
  window.cloud = {
    auth: {
      getSession: async function () { return { data: null, error: null }; },
      signInWithPassword: async function () { return { error: { message: '本地版无需登录' } }; },
      signOut: async function () { return {}; },
      sendOtp: async function () { return { error: { message: '本地版无需登录' } }; },
      verifyOtp: async function () { return { error: { message: '本地版无需登录' } }; }
    },
    models: { list: async function () { return []; } },
    chat: { completions: { create: async function () { throw new Error('本地版不调用云端 AI'); } } },
    database: {
      from: function (table) {
        const db = loadDB();
        const key = table === 'principal_evals' ? 'principalEvals' : table === 'monthly_cards' ? 'monthlyCards' : table;
        const api = {
          _filters: [],
          select: function () { return api; },
          order: function () { return api; },
          eq: function (k, v) { api._filters.push([k, v]); return api; },
          maybeSingle: function () {
            const rows = api._rows();
            return Promise.resolve({ data: rows[0] || null, error: null });
          },
          then: function (resolve) {
            return Promise.resolve({ data: api._rows(), error: null }).then(resolve);
          },
          _rows: function () {
            let rows = (db[key] || []).slice();
            if (table === 'meetings') rows = rows.map(toMeetingRow);
            else if (table === 'principal_evals') rows = rows.map(toEvalRow);
            else if (table === 'monthly_cards') rows = rows.map(toCardRow);
            api._filters.forEach(function (f) {
              rows = rows.filter(function (r) { return String(r[f[0]]) === String(f[1]); });
            });
            return rows;
          },
          insert: function (rec) {
            const id = Math.max.apply(null, [0].concat((db[key] || []).map(function (x) { return +x.id || 0; }))) + 1;
            const row = Object.assign({ id: id }, rec);
            (db[key] = db[key] || []).push(row);
            saveDB();
            return Promise.resolve({ data: [row], error: null });
          },
          update: function (rec) {
            return {
              eq: function (k, v) {
                (db[key] || []).forEach(function (r) {
                  if (String(r[k]) === String(v)) Object.assign(r, rec);
                });
                saveDB();
                return Promise.resolve({ data: null, error: null });
              }
            };
          },
          delete: function () {
            return {
              eq: function (k, v) {
                db[key] = (db[key] || []).filter(function (r) { return String(r[k]) !== String(v); });
                saveDB();
                return Promise.resolve({ data: null, error: null });
              }
            };
          }
        };
        return api;
      }
    }
  };
})();
