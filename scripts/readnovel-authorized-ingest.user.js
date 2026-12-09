// ==UserScript==
// @name         ReadNovel Universal Auto-Crawler Bridge
// @namespace    https://readnovel.app/
// @version      2.1
// @description  Extracts novel chapters across changing domains (69shu, Biquge, NovelDex, trxs.cc, etc.) and sends them to ReadNovel & Cloudflare R2
// @author       ReadNovel
// @match        *://*/*
// @grant        GM_xmlhttpRequest
// @connect      *
// @run-at       document-idle
// ==/UserScript==

(function() {
  'use strict';

  // --- CONFIGURATION ---
  const DEFAULT_API_URL = 'https://your-domain.vercel.app/api/public/ingest-chapter';
  const DEFAULT_SECRET = 'your-secret-key-at-least-32-chars'; // Must match CRAWL_SECRET in Vercel
  const CRAWL_DELAY_MS = 2500; // Pause between chapters (avoids rate limits & bans)

  // Session keys for auto-crawling across page navigations
  const STATE_KEY = 'rn_crawler_state';

  function getState() {
    try {
      return JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function setState(state) {
    if (!state) {
      sessionStorage.removeItem(STATE_KEY);
    } else {
      sessionStorage.setItem(STATE_KEY, JSON.stringify(state));
    }
  }

  // --- 1. UNIVERSAL "NEXT CHAPTER" LINK DETECTION ---
  function findNextChapterUrl() {
    // 1. Direct check for Chinese navigation containers (trxs.cc, 69shu, biquge)
    const navContainers = document.querySelectorAll('.pageNav, .bottem2, .bottem, .page1, .read_page, #read_page');
    for (const nav of navContainers) {
      const links = nav.querySelectorAll('a');
      for (const a of links) {
        const text = a.innerText.trim();
        if (text === '下一章' || text === '下一页' || text === '下页' || text.includes('下一章')) {
          if (a.href && !a.href.includes('javascript') && a.href !== window.location.href) {
            return a.href;
          }
        }
      }
    }

    // 2. Standard CSS selectors across novel platforms
    const selectorCandidates = [
      'a[rel="next"]',
      'a.next',
      'a.next-chapter',
      '#next_url',
      '#pb_next',
      '#linkNext',
      '.page-next a',
      '.next a',
      'a#next',
      'a.btn-next'
    ];
    for (const sel of selectorCandidates) {
      const el = document.querySelector(sel);
      if (el && el.href && !el.href.includes('javascript') && el.href !== window.location.href) {
        return el.href;
      }
    }

    // 3. Scan all <a> tags on page for Next keywords (Chinese & English)
    const allLinks = Array.from(document.querySelectorAll('a'));
    for (const a of allLinks) {
      const text = (a.innerText || a.textContent || '').trim();
      if (
        text === '下一章' ||
        text === '下一页' ||
        text === '下页' ||
        text === '下章' ||
        text.includes('下一章') ||
        text.includes('下一页') ||
        /^next(\s+chapter)?$/i.test(text)
      ) {
        const href = a.getAttribute('href');
        if (href && !href.startsWith('javascript') && href !== '#' && a.href !== window.location.href) {
          return a.href;
        }
      }
    }

    return null;
  }

  // --- 2. CHINESE TEXT CLEANER ---
  function cleanChineseText(rawText) {
    if (!rawText) return '';
    return rawText
      .replace(/本章未完[，,]请点击下一页继续阅读.*$/gm, '')
      .replace(/请记住本书首发域名.*$/gm, '')
      .replace(/69书吧.*最新章节.*$/gm, '')
      .replace(/一秒记住.*免费阅读！/gm, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // --- 3. UNIVERSAL CONTENT & TITLE EXTRACTION ---
  function extractChapterData() {
    // A. Title extraction
    let title = '';
    const titleEl = document.querySelector('h1, .readDetail h1, .read_chapterDetail h1, .txtnav h1, .bookname h1, #title, .chapter-title');
    if (titleEl) {
      title = titleEl.innerText.trim();
    } else {
      title = document.title.split(/[_|-]/)[0].trim();
    }

    // B. Chapter number extraction
    let chapterNumber = 1;
    const numMatch = title.match(/第\s*(\d+)\s*[章回节集]/) ||
                     title.match(/(?:chapter|ch\.?)\s*(\d+)/i) ||
                     window.location.pathname.match(/\/(\d+)\.html/i) ||
                     title.match(/\b(\d+)\b/);
    if (numMatch && numMatch[1]) {
      chapterNumber = parseInt(numMatch[1], 10);
    }

    // C. Content extraction
    let content = '';

    // 1. NovelDex Scrambled Paragraphs
    const ndContainers = document.querySelectorAll('div[data-nha-scheme]');
    if (ndContainers.length > 0) {
      const paragraphs = [];
      document.querySelectorAll('p[data-paragraph-index]').forEach(p => {
        const idx = parseInt(p.getAttribute('data-paragraph-index'), 10);
        if (!isNaN(idx)) {
          const text = p.innerText.replace(/[\u200B-\u200D\uFEFF\u2060]/g, '').trim();
          if (text) paragraphs.push({ idx, text });
        }
      });
      paragraphs.sort((a, b) => a.idx - b.idx);
      if (paragraphs.length > 0) {
        content = paragraphs.map(p => p.text).join('\n\n');
      }
    }

    // 2. 69shu / 69shuba (.txtnav)
    if (!content) {
      const txtnav = document.querySelector('.txtnav');
      if (txtnav) {
        const clone = txtnav.cloneNode(true);
        clone.querySelectorAll('h1, .hide720, .txtright, script, style, .page1, .bottem2, a').forEach(el => el.remove());
        content = clone.innerText.trim();
      }
    }

    // 3. trxs.cc, Biquge, UU看书, and other Chinese novel sites
    if (!content) {
      const contentSelectors = [
        '.read_chapterDetail', // trxs.cc / 同人小说网
        '.readDetail',
        '#readContent_set',
        '.readContent',
        '#content',            // Classic 笔趣阁 (Biquge)
        '#htmlContent',
        '#chaptercontent',
        '#chapterContent',
        '#contentbox',         // UU看书
        '.contentbox',
        '#booktxt',
        '.booktxt',
        '#booktext',
        '.read_box',
        '#read_box',
        '.read-content',
        '.readcontent',
        '#txtContent',
        'div.content',
        'article'
      ];

      for (const selector of contentSelectors) {
        const el = document.querySelector(selector);
        if (el) {
          const pTags = el.querySelectorAll('p');
          if (pTags.length >= 3) {
            const lines = Array.from(pTags)
              .map(p => p.innerText.trim())
              .filter(Boolean);
            content = lines.join('\n\n');
          } else {
            content = el.innerText.trim();
          }
          if (content.length > 100) break;
        }
      }
    }

    // 4. Fallback: Find container with highest Chinese character count
    if (!content || content.length < 50) {
      const candidates = document.querySelectorAll('div, article, section');
      let bestCandidate = null;
      let maxChineseCount = 0;

      for (const el of candidates) {
        if (el.matches('header, footer, nav, aside, .sidebar, .comments, #header, #footer, .pageNav')) continue;
        const text = el.innerText || '';
        const chineseCount = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
        if (chineseCount > maxChineseCount) {
          maxChineseCount = chineseCount;
          bestCandidate = el;
        }
      }

      if (bestCandidate && maxChineseCount > 100) {
        content = bestCandidate.innerText.trim();
      }
    }

    // Validation
    if (!content || content.length < 50) {
      throw new Error('Chapter text could not be found with current selectors.');
    }

    // Resolve next chapter link
    const nextUrl = findNextChapterUrl();

    return {
      title,
      chapterNumber,
      content: cleanChineseText(content),
      nextUrl
    };
  }

  // --- 4. TRANSMISSION ---
  function sendChapter(apiUrl, secret, payload) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url: apiUrl,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${secret}`
        },
        data: JSON.stringify(payload),
        onload: (res) => {
          if (res.status >= 200 && res.status < 300) {
            resolve(JSON.parse(res.responseText || '{}'));
          } else {
            reject(new Error(`Server returned HTTP ${res.status}: ${res.responseText}`));
          }
        },
        onerror: (err) => reject(err)
      });
    });
  }

  // --- 5. FLOATING UI CONTROL PANEL ---
  function createControlPanel() {
    const existing = document.getElementById('rn-crawler-panel');
    if (existing) existing.remove();

    const state = getState() || {};
    const isChineseSite = /[\u4e00-\u9fa5]/.test(document.title) || document.querySelector('.txtnav, #content, .read_chapterDetail');

    const panel = document.createElement('div');
    panel.id = 'rn-crawler-panel';
    panel.style.cssText = `
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 2147483647;
      background: #1e1e2e;
      color: #cdd6f4;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 13px;
      padding: 14px;
      border-radius: 12px;
      box-shadow: 0 10px 30px rgba(0,0,0,0.6);
      border: 1px solid #45475a;
      width: 270px;
      transition: all 0.2s ease-in-out;
    `;

    const defaultLang = state.language || (isChineseSite ? 'original' : 'translated');

    panel.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <strong style="font-size:14px; color:#cba6f7;">📖 ReadNovel Crawler</strong>
        <span id="rn-status" style="font-size:11px; color:#a6adc8;">${state.active ? 'Running...' : 'Idle'}</span>
      </div>
      <div id="rn-body" style="display:flex; flex-direction:column; gap:8px;">
        <label style="font-size:11px;">Novel Slug:
          <input type="text" id="rn-slug" value="${state.novelSlug || ''}" placeholder="e.g. martial-peak" style="width:100%; box-sizing:border-box; background:#313244; color:#fff; border:1px solid #585b70; border-radius:6px; padding:6px; margin-top:3px;" />
        </label>
        <label style="font-size:11px;">Save as:
          <select id="rn-language" style="width:100%; box-sizing:border-box; background:#313244; color:#fff; border:1px solid #585b70; border-radius:6px; padding:6px; margin-top:3px;">
            <option value="original" ${defaultLang === 'original' ? 'selected' : ''}>Original (Raw Chinese / Source)</option>
            <option value="translated" ${defaultLang === 'translated' ? 'selected' : ''}>Translated (English)</option>
          </select>
        </label>
        <div style="display:flex; gap:8px;">
          <label style="font-size:11px; flex:1;">Start Ch #:
            <input type="number" id="rn-curr-num" value="${state.currentChapterNumber || 1}" style="width:100%; box-sizing:border-box; background:#313244; color:#fff; border:1px solid #585b70; border-radius:6px; padding:6px; margin-top:3px;" />
          </label>
          <label style="font-size:11px; flex:1;">Total chapters:
            <input type="number" id="rn-total" value="${state.remaining || 50}" style="width:100%; box-sizing:border-box; background:#313244; color:#fff; border:1px solid #585b70; border-radius:6px; padding:6px; margin-top:3px;" />
          </label>
        </div>
        <button id="rn-action-btn" style="background:${state.active ? '#f38ba8' : '#a6e3a1'}; color:#11111b; font-weight:bold; border:none; border-radius:6px; padding:8px; cursor:pointer; margin-top:4px;">
          ${state.active ? 'Stop Crawling' : 'Start Auto-Crawl'}
        </button>
      </div>
    `;

    document.body.appendChild(panel);

    const btn = document.getElementById('rn-action-btn');
    btn.onclick = () => {
      const activeState = getState();
      if (activeState && activeState.active) {
        setState(null);
        btn.textContent = 'Start Auto-Crawl';
        btn.style.background = '#a6e3a1';
        document.getElementById('rn-status').textContent = 'Stopped';
      } else {
        const language = document.getElementById('rn-language').value;
        const slug = document.getElementById('rn-slug').value.trim();
        const startNum = parseInt(document.getElementById('rn-curr-num').value, 10) || 1;
        const total = parseInt(document.getElementById('rn-total').value, 10) || 1;

        if (!slug) {
          alert('Please enter your novel slug first!');
          return;
        }

        setState({
          active: true,
          novelSlug: slug,
          currentChapterNumber: startNum,
          remaining: total,
          language
        });

        processCurrentPage();
      }
    };
  }

  // --- 6. RUN CRAWL STEP ---
  async function processCurrentPage() {
    const state = getState();
    if (!state || !state.active) return;

    const statusEl = document.getElementById('rn-status');
    const btn = document.getElementById('rn-action-btn');
    if (statusEl) statusEl.textContent = `Scraping Ch. ${state.currentChapterNumber}...`;
    if (btn) {
      btn.textContent = 'Stop Crawling';
      btn.style.background = '#f38ba8';
    }

    try {
      const { title, content, nextUrl } = extractChapterData();

      if (!content || content.length < 50) {
        throw new Error('Chapter text could not be found with current selectors.');
      }

      if (statusEl) statusEl.textContent = `Uploading Ch. ${state.currentChapterNumber}...`;

      await sendChapter(DEFAULT_API_URL, DEFAULT_SECRET, {
        novelSlug: state.novelSlug,
        chapterNumber: state.currentChapterNumber,
        title: title || `Chapter ${state.currentChapterNumber}`,
        content: content,
        language: state.language || 'original',
        sourceUrl: window.location.href
      });

      console.log(`[ReadNovel] Chapter ${state.currentChapterNumber} stored successfully! Next URL: ${nextUrl}`);

      const nextRemaining = state.remaining - 1;
      if (nextRemaining <= 0 || !nextUrl) {
        if (statusEl) statusEl.textContent = nextUrl ? 'Done!' : 'Reached last chapter!';
        setState(null);
        if (btn) {
          btn.textContent = 'Start Auto-Crawl';
          btn.style.background = '#a6e3a1';
        }
        return;
      }

      // Update state for next chapter
      setState({
        active: true,
        novelSlug: state.novelSlug,
        currentChapterNumber: state.currentChapterNumber + 1,
        remaining: nextRemaining,
        language: state.language
      });

      if (statusEl) statusEl.textContent = `Next in ${(CRAWL_DELAY_MS / 1000).toFixed(1)}s...`;

      setTimeout(() => {
        window.location.href = nextUrl;
      }, CRAWL_DELAY_MS);

    } catch (err) {
      console.error('[ReadNovel Crawler Error]', err);
      if (statusEl) statusEl.textContent = 'Error';
      setState(null);
      if (btn) {
        btn.textContent = 'Start Auto-Crawl';
        btn.style.background = '#a6e3a1';
      }
      alert('Crawler Error: ' + err.message);
    }
  }

  // --- INITIALIZATION ---
  function init() {
    createControlPanel();
    const state = getState();
    if (state && state.active) {
      setTimeout(processCurrentPage, 1000);
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    init();
  } else {
    window.addEventListener('DOMContentLoaded', init);
  }

})();
