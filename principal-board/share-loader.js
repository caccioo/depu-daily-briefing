/* 分享查阅版加载器：从 #k= 读取密钥，解密 data.enc.json 后启动看板。 */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function showGate(msg) {
    const gate = $('share_gate');
    if (gate) gate.style.display = 'flex';
    const m = $('share_msg');
    if (m) m.textContent = msg;
  }
  function hideGate() {
    const gate = $('share_gate');
    if (gate) gate.style.display = 'none';
  }
  function b64urlToBytes(s) {
    s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
    const pad = s.length % 4;
    if (pad) s += '='.repeat(4 - pad);
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function getKeyFromLocation() {
    const hash = location.hash || '';
    const q = hash.indexOf('k=');
    if (q >= 0) {
      const v = hash.slice(q + 2).split('&')[0];
      if (v) return v;
    }
    const params = new URLSearchParams(location.search);
    if (params.get('k')) return params.get('k');
    try { return sessionStorage.getItem('pb_share_key') || ''; } catch (e) { return ''; }
  }

  async function main() {
    if (!window.crypto || !crypto.subtle) {
      showGate('当前浏览器不支持安全解密，请使用 Chrome / Edge / Safari 打开。');
      return;
    }
    const keyStr = getKeyFromLocation();
    if (!keyStr) {
      showGate('分享链接不完整。请向发送人索取完整链接。');
      return;
    }
    try { sessionStorage.setItem('pb_share_key', keyStr); } catch (e) {}

    const resp = await fetch('data.enc.json', { cache: 'no-store' });
    if (!resp.ok) { showGate('数据加载失败，请稍后重试。'); return; }
    const enc = await resp.json();

    const key = await crypto.subtle.importKey(
      'raw', b64urlToBytes(keyStr), { name: 'AES-GCM' }, false, ['decrypt']
    );
    const ct = b64urlToBytes(enc.data);
    const tag = b64urlToBytes(enc.tag);
    const buf = new Uint8Array(ct.length + tag.length);
    buf.set(ct, 0);
    buf.set(tag, ct.length);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64urlToBytes(enc.iv), tagLength: 128 }, key, buf
    );
    const data = JSON.parse(new TextDecoder().decode(plain));

    // 清掉地址栏里的密钥，避免截图/转发时泄露；刷新时用 sessionStorage 的副本。
    try { history.replaceState(null, '', location.pathname + '#home'); } catch (e) {}
    hideGate();
    if (typeof window.__startBoard === 'function') {
      window.BOARD_DATA = data;
      window.__startBoard(data);
    } else {
      showGate('看板加载失败，请刷新重试。');
    }
  }

  function boot() {
    main().catch(function () {
      showGate('解密失败：链接可能不完整或已失效，请向发送人索取最新链接。');
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
