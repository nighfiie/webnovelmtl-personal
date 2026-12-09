// ==UserScript==
// @name         ReadNovel Authorized Chapter Import
// @namespace    readnovel
// @version      1.0.0
// @description  Submit visible chapter text only on sources where automated extraction is permitted.
// @match        https://permitted-source.example/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @connect      localhost
// @connect      your-readnovel-host.example
// ==/UserScript==
(() => {
  'use strict';
  const saved = (key, fallback = '') => GM_getValue(key, fallback);
  const panel = document.createElement('section');
  panel.style.cssText = 'position:fixed;z-index:2147483647;right:12px;top:12px;width:280px;padding:12px;background:#fff;color:#111;border:1px solid #777;border-radius:8px;font:13px sans-serif;box-shadow:0 2px 12px #0004';
  panel.innerHTML = '<strong>ReadNovel import</strong><div id="rn-fields"></div><p id="rn-status">Ready</p><button id="rn-start">Submit this chapter</button> <button id="rn-pause">Pause</button>';
  document.body.append(panel);
  const fields = panel.querySelector('#rn-fields');
  const addField = (key, label, placeholder = '') => {
    const input = document.createElement('input'); input.type = key === 'secret' ? 'password' : 'text'; input.placeholder = placeholder; input.value = saved(key); input.setAttribute('aria-label', label);
    input.style.cssText = 'box-sizing:border-box;width:100%;margin-top:6px;padding:6px';
    input.addEventListener('change', () => GM_setValue(key, input.value)); fields.append(input); return input;
  };
  const endpoint = addField('endpoint', 'Ingestion endpoint', 'https://readnovel.example/api/public/ingest-chapter');
  const secret = addField('secret', 'Ingestion secret');
  const slug = addField('slug', 'ReadNovel slug');
  const max = addField('max', 'Maximum chapters (1-500)', '1');
  const status = panel.querySelector('#rn-status');
  let paused = false;
  panel.querySelector('#rn-pause').onclick = () => { paused = true; status.textContent = 'Paused'; };
  panel.querySelector('#rn-start').onclick = async () => {
    if (paused) { status.textContent = 'Paused. Reload and start again to resume.'; return; }
    const title = document.querySelector('h1')?.innerText?.trim();
    const content = document.querySelector('article, main')?.innerText?.trim();
    const chapterNumber = Number(location.pathname.match(/(?:chapter|chapters?)[-/]?(\d+)/i)?.[1]);
    if (!endpoint.value || !secret.value || !slug.value || !title || !content || !Number.isInteger(chapterNumber) || chapterNumber < 1) {
      status.textContent = 'Set endpoint, secret and slug; chapter title/content/number must be visible.'; return;
    }
    status.textContent = 'Submitting chapter 1…';
    try {
      const result = await new Promise((resolve, reject) => GM_xmlhttpRequest({ method: 'POST', url: endpoint.value, headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${secret.value}` }, data: JSON.stringify({ novelSlug: slug.value, chapterNumber, title, content, language: 'original', sourceUrl: location.href }), onload: response => { let data; try { data = JSON.parse(response.responseText); } catch { reject(new Error(`Server returned HTTP ${response.status} with invalid JSON`)); return; } if (response.status < 200 || response.status >= 300) reject(new Error(`${data.error || `HTTP ${response.status}`}: ${data.message || 'Submission failed'}`)); else resolve(data); }, onerror: () => reject(new Error('Network request failed')) }));
      status.textContent = `Saved chapter ${result.chapterNumber} (${result.storage}); limit ${Math.max(1, Math.min(500, Number(max.value) || 1))}.`;
    } catch (error) { status.textContent = error.message; }
  };
})();
