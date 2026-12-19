// ==UserScript==
// @name         Page Turn — 网页分段滚轮跳转
// @namespace    https://gitee.com/ljyzp
// @version      0.1.0
// @description  按住右键 + 滚轮，在页面顶部、视频、评论区和页底之间跳转；B 站评论区可设最热/按时间排序。
// @author       刘俊彦（字镇朴）
// @copyright    2026 刘俊彦（字镇朴）
// @license      AGPL-3.0-or-later
// @match        *://*/*
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// ==/UserScript==

/*
 * Page Turn / page-turn.user.js
 * Copyright (C) 2026 刘俊彦（字镇朴）
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * 本文件是 Page Turn 的一部分。
 * Page Turn 是自由软件：你可以再分发之和/或依照自由软件基金会发布的
 * GNU Affero 通用公共许可证修改之，无论是版本 3 许可证，还是（按你的决定）
 * 任何以后版本。
 *
 * 发布 Page Turn 是希望它能有用，但是并无保障；甚至连可销售和符合某个
 * 特定目的都不保证。请参看 GNU Affero 通用公共许可证，了解详情。
 *
 * 你应该随程序获得一份 GNU Affero 通用公共许可证的复本。如果没有，请看
 * LICENSE 或 <https://www.gnu.org/licenses/>。
 *
 * 正式许可证文本以 LICENSE 中的英文 GNU AGPL 为准。
 */
(function () {
  "use strict";
  let topFrame = true;
  try { topFrame = window.top === window; } catch (error) { topFrame = false; }
  if (!topFrame) return;
  const pageWindow = (() => {
    try { return typeof unsafeWindow !== "undefined" ? unsafeWindow : window; } catch (error) { return window; }
  })();
  if (pageWindow.__PAGE_TURN__ !== undefined) return;

  const VERSION = "0.1.0";
  const STYLE_ID = "page-turn-style";
  const HUD_ID = "page-turn-hud";
  const WHEEL_THRESHOLD = 42;
  const WHEEL_IDLE_MS = 250;
  const HUD_VISIBLE_MS = 1600;
  const SCROLL_TOLERANCE = 4;
  const MIN_STOP_GAP = 8;
  const COMMENT_SORT_KEY = "commentSort";
  const SORT_SITE = "site";
  const SORT_HOT = "hot";
  const SORT_TIME = "time";
  const IGNORE_SELECTOR = `input, textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"], [role="searchbox"], [data-page-turn-ignore]`;
  const COMMENT_SELECTOR = `[id*="comment" i], [class*="comment" i], [id*="reply" i], [class*="reply" i], [aria-label*="comment" i], [aria-label*="评论"], [data-testid*="comment" i], bili-comments, ytd-comments, #disqus_thread, #giscus, #utterances`;

  const CSS = [
    "#page-turn-hud{position:fixed;z-index:2147483000;top:50%;right:24px;transform:translateY(-50%) translateX(8px);",
    "box-sizing:border-box;max-width:260px;padding:6px 10px;border:.5px solid rgba(255,255,255,.16);border-radius:999px;",
    "background:rgba(27,27,31,.88);box-shadow:0 4px 18px rgba(0,0,0,.32);backdrop-filter:blur(8px);color:#c9c9cf;",
    "font-family:system-ui,-apple-system,sans-serif;font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;",
    "letter-spacing:.01em;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .12s ease,transform .12s ease;}",
    "#page-turn-hud[data-visible]{opacity:1;transform:translateY(-50%) translateX(0);}",
    "@media (prefers-reduced-motion:reduce){#page-turn-hud{transition:none;}}",
  ].join("");

  const SITE_ADAPTERS = [
    {
      id: "bilibili",
      match: (host) => /(^|\.)bilibili\.com$/i.test(host),
      video: () => document.querySelector("#bilibili-player, .bpx-player-container, #playerWrap"),
      comments: () => document.querySelector("#commentapp, bili-comments, #comment"),
    },
    {
      id: "youtube",
      match: (host) => /(^|\.)youtube\.com$/i.test(host) || /(^|\.)youtu\.be$/i.test(host),
      video: () => document.querySelector("#movie_player, ytd-player, video.html5-main-video"),
      comments: () => document.querySelector("#comments, ytd-comments"),
    },
  ];

  function readSetting(key, fallback) {
    try {
      if (typeof GM_getValue === "function") return GM_getValue(key, fallback);
    } catch (error) {}
    try {
      const raw = window.localStorage.getItem("page-turn:" + key);
      if (raw !== null) return JSON.parse(raw);
    } catch (error) {}
    return fallback;
  }

  function writeSetting(key, value) {
    try {
      if (typeof GM_setValue === "function") { GM_setValue(key, value); return; }
    } catch (error) {}
    try { window.localStorage.setItem("page-turn:" + key, JSON.stringify(value)); } catch (error) {}
  }

  function isChinese() {
    const language = String((document.documentElement && document.documentElement.lang) || navigator.language || "").toLowerCase();
    return language.startsWith("zh");
  }

  function labels() {
    return isChinese()
      ? { top: "页面顶部", video: "视频", comments: "评论", bottom: "页底" }
      : { top: "Page top", video: "Video", comments: "Comments", bottom: "Page bottom" };
  }

  let hudEl = null;
  let hudTimer = 0;
  function ensureUI() {
    if (document.documentElement === null) return;
    if (document.getElementById(STYLE_ID) === null) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      (document.head || document.documentElement).appendChild(style);
    }
    hudEl = document.getElementById(HUD_ID);
    if (hudEl === null && document.body !== null) {
      hudEl = document.createElement("div");
      hudEl.id = HUD_ID;
      hudEl.setAttribute("role", "status");
      hudEl.setAttribute("aria-live", "polite");
      hudEl.setAttribute("aria-hidden", "true");
      document.body.appendChild(hudEl);
    }
  }
  function showMessage(text) {
    ensureUI();
    if (hudEl === null) return;
    hudEl.textContent = text;
    hudEl.dataset.visible = "";
    hudEl.removeAttribute("aria-hidden");
    if (hudTimer !== 0) clearTimeout(hudTimer);
    hudTimer = window.setTimeout(() => {
      hudTimer = 0;
      if (hudEl !== null) {
        hudEl.removeAttribute("data-visible");
        hudEl.setAttribute("aria-hidden", "true");
      }
    }, HUD_VISIBLE_MS);
  }

  function isElement(node) { return node instanceof Element; }
  function makeDocumentScroller() {
    const root = document.scrollingElement || document.documentElement;
    return {
      isDocument: true,
      element: root,
      scrollTop() { return window.scrollY || root.scrollTop || 0; },
      setScrollTop(value) {
        const max = Math.max(0, root.scrollHeight - root.clientHeight);
        const top = Math.max(0, Math.min(max, value));
        try { window.scrollTo({ left: window.scrollX, top, behavior: "instant" }); } catch (error) { window.scrollTo(window.scrollX, top); }
        if (Math.abs((window.scrollY || root.scrollTop || 0) - top) > 1) root.scrollTop = top;
      },
      clientHeight() { return window.innerHeight || root.clientHeight; },
      scrollHeight() { return Math.max(root.scrollHeight, document.body === null ? 0 : document.body.scrollHeight); },
      rect() { return { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight, right: window.innerWidth, bottom: window.innerHeight }; },
      contains() { return true; },
    };
  }
  function makeElementScroller(element) {
    return {
      isDocument: false,
      element,
      scrollTop() { return element.scrollTop; },
      setScrollTop(value) {
        const max = Math.max(0, element.scrollHeight - element.clientHeight);
        const top = Math.max(0, Math.min(max, value));
        try { element.scrollTo({ top, behavior: "instant" }); } catch (error) { element.scrollTop = top; }
        if (Math.abs(element.scrollTop - top) > 1) element.scrollTop = top;
      },
      clientHeight() { return element.clientHeight; },
      scrollHeight() { return element.scrollHeight; },
      rect() { return element.getBoundingClientRect(); },
      contains(node) { return isElement(node) && element.contains(node); },
    };
  }
  function scrollerAlive(scroller) {
    return scroller !== null && (scroller.isDocument || (scroller.element.isConnected && scroller.element.getClientRects().length > 0));
  }
  function resolveScroller(target, x, y) {
    if (pageWindow.__DSH_TURN__ !== undefined) return null;
    const candidates = [];
    if (isElement(target)) candidates.push(target);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      try { for (const element of document.elementsFromPoint(x, y)) candidates.push(element); } catch (error) {}
    }
    for (const candidate of candidates) {
      let node = isElement(candidate) ? candidate : null;
      while (node !== null && node !== document.documentElement && node !== document.body) {
        if (node instanceof HTMLElement || node instanceof SVGElement) {
          const style = getComputedStyle(node);
          const overflow = style.overflowY || style.overflow;
          if (/(auto|scroll|overlay)/.test(overflow) && node.scrollHeight > node.clientHeight + 8) {
            const rect = node.getBoundingClientRect();
            if (rect.width >= window.innerWidth * 0.35 && rect.height >= window.innerHeight * 0.35) {
              return makeElementScroller(node);
            }
          }
        }
        node = node.parentElement;
      }
    }
    const root = document.scrollingElement || document.documentElement;
    if (root !== null && root.scrollHeight > root.clientHeight + 8) return makeDocumentScroller();
    return null;
  }
  function resolveDefaultScroller() {
    if (pageWindow.__DSH_TURN__ !== undefined) return null;
    return resolveScroller(document.body, window.innerWidth / 2, window.innerHeight / 2);
  }

  function isVisibleElement(element) {
    if (!isElement(element) || !element.isConnected) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    const style = getComputedStyle(element);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse" || Number(style.opacity) === 0) return false;
    return true;
  }
  function isFixedOrSticky(element) {
    let node = element;
    while (node !== null && node !== document.body && node !== document.documentElement) {
      const style = getComputedStyle(node);
      if (style.position === "fixed" || style.position === "sticky") return true;
      node = node.parentElement;
    }
    return false;
  }
  function usableSegmentElement(element, scroller) {
    return isElement(element) && isVisibleElement(element) && (scroller.isDocument || scroller.contains(element));
  }
  function topInset(scroller) {
    if (!scroller.isDocument) return 0;
    let inset = 0;
    for (const fraction of [0.25, 0.5, 0.75, 0.9]) {
      let elements = [];
      try { elements = document.elementsFromPoint(window.innerWidth * fraction, 4); } catch (error) { elements = []; }
      for (const element of elements.slice(0, 8)) {
        if (!isElement(element)) continue;
        const style = getComputedStyle(element);
        if (style.position !== "fixed" && style.position !== "sticky") continue;
        const rect = element.getBoundingClientRect();
        if (rect.top > 8 || rect.height < 20 || rect.height > window.innerHeight * 0.3) continue;
        if (rect.width < window.innerWidth * 0.35) continue;
        inset = Math.max(inset, rect.bottom);
      }
    }
    return Math.min(Math.max(0, inset), window.innerHeight * 0.4);
  }

  function currentAdapter() {
    const host = location.hostname;
    return SITE_ADAPTERS.find((adapter) => adapter.match(host)) || null;
  }
  function isLikelyVideoFrame(frame) {
    const descriptor = [
      frame.getAttribute("src") || "",
      frame.getAttribute("title") || "",
      frame.getAttribute("id") || "",
      typeof frame.className === "string" ? frame.className : "",
    ].join(" ");
    if (/(youtube|youtu\.be|vimeo|bilibili|brightcove|jwplayer|dailymotion|player\.|video)/i.test(descriptor)) return true;
    if (frame.hasAttribute("allowfullscreen") && /fullscreen|picture-in-picture/i.test(frame.getAttribute("allow") || "")) return true;
    return false;
  }
  function resolveVideoContainer(video) {
    let best = video;
    const base = video.getBoundingClientRect();
    const maxWidth = base.width * 1.15 + 4;
    const maxHeight = Math.max(base.height * 1.35, base.height + 120);
    let node = video.parentElement;
    while (node !== null && node !== document.body && node !== document.documentElement) {
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) break;
      if (rect.width > maxWidth || rect.height > maxHeight) break;
      if (rect.top > base.top + 4 || rect.bottom < base.bottom - 4) break;
      if (!isVisibleElement(node)) break;
      best = node;
      node = node.parentElement;
    }
    return best;
  }
  function findVideoTarget(scroller) {
    const adapter = currentAdapter();
    if (adapter !== null && typeof adapter.video === "function") {
      const selected = adapter.video();
      if (usableSegmentElement(selected, scroller)) return selected;
    }
    const candidates = [];
    for (const video of document.querySelectorAll("video")) {
      if (!usableSegmentElement(video, scroller)) continue;
      if (isFixedOrSticky(video)) continue;
      const rect = video.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 90 || rect.width * rect.height < 20000) continue;
      candidates.push({ element: resolveVideoContainer(video), area: rect.width * rect.height });
    }
    for (const frame of document.querySelectorAll("iframe")) {
      if (!isLikelyVideoFrame(frame) || !usableSegmentElement(frame, scroller)) continue;
      if (isFixedOrSticky(frame)) continue;
      const rect = frame.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 90 || rect.width * rect.height < 20000) continue;
      candidates.push({ element: frame, area: rect.width * rect.height });
    }
    candidates.sort((left, right) => right.area - left.area);
    return candidates.length > 0 ? candidates[0].element : null;
  }
  function findCommentsTarget(scroller, videoTarget) {
    const adapter = currentAdapter();
    if (adapter !== null && typeof adapter.comments === "function") {
      const selected = adapter.comments();
      if (usableSegmentElement(selected, scroller)) return selected;
    }
    let candidates = [];
    try { candidates = [...document.querySelectorAll(COMMENT_SELECTOR)]; } catch (error) { candidates = []; }
    let best = null;
    let bestScore = 0;
    const negative = /(?:^|[\s_-])(button|btn|icon|avatar|badge|count|input|textarea|editor|form|submit|send|menu|toolbar|actions?|like|share|report|toggle|switch)(?:[\s_-]|$)/;
    const strong = /(?:^|[\s_-])(comments?|commentapp|comment[-_]?(?:list|area|section|container|wrap|box|thread)|disqus_thread|giscus|utterances|reply[-_]?(?:list|area|section|container))(?=$|[\s_-])/;
    for (const element of candidates) {
      if (!usableSegmentElement(element, scroller)) continue;
      if (element.closest("header, nav, footer, a, button, input, textarea, select") !== null) continue;
      if (videoTarget !== null && (element.contains(videoTarget) || videoTarget.contains(element))) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < Math.min(240, window.innerWidth * 0.3) || rect.height < 80) continue;
      const descriptor = [
        element.id || "",
        typeof element.className === "string" ? element.className : "",
        element.getAttribute("aria-label") || "",
        element.getAttribute("data-testid") || "",
      ].join(" ").toLowerCase();
      if (negative.test(descriptor)) continue;
      let score = 0;
      const id = String(element.id || "").toLowerCase();
      const tag = element.tagName.toLowerCase();
      if (/^(comments?|commentapp|comment-list|comment-section|disqus_thread|giscus|utterances)$/.test(id)) score += 120;
      if (tag === "bili-comments" || tag === "ytd-comments" || tag === "giscus" || tag === "utterances") score += 120;
      if (strong.test(descriptor)) score += 80;
      else if (/comment|reply|评论/.test(descriptor)) score += 35;
      if (/comment|reply|评论|讨论/.test(element.getAttribute("aria-label") || "")) score += 40;
      score += Math.min(60, Math.log2(Math.max(1, rect.height)) * 7);
      score += Math.min(20, (rect.width / Math.max(1, window.innerWidth)) * 20);
      if (score > bestScore) { bestScore = score; best = element; }
    }
    if (best !== null && bestScore >= 50) return best;
    const headingPattern = /^(评论|评论列表|评论区|留言|讨论|讨论区|comments?|discussion|replies|responses)(\s*[\(（\[【]?\s*[\d.,万千kK+]+[\)）\]】]?)?$/i;
    for (const heading of document.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]")) {
      if (!usableSegmentElement(heading, scroller)) continue;
      if (heading.closest("header, nav") !== null) continue;
      const text = (heading.textContent || "").replace(/\s+/g, " ").trim();
      if (!headingPattern.test(text)) continue;
      return heading;
    }
    return null;
  }

  function elementTopInScroller(scroller, element) {
    const scrollerRect = scroller.rect();
    const rect = element.getBoundingClientRect();
    return scroller.scrollTop() + rect.top - scrollerRect.top;
  }
  function targetForElementTop(scroller, element, viewportOffset) {
    const max = Math.max(0, scroller.scrollHeight() - scroller.clientHeight());
    return Math.max(0, Math.min(max, elementTopInScroller(scroller, element) - viewportOffset));
  }
  function targetForVideo(scroller, element) {
    const scrollerRect = scroller.rect();
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const max = Math.max(0, scroller.scrollHeight() - scroller.clientHeight());
    const viewportHeight = scroller.clientHeight();
    const inset = Math.min(topInset(scroller), Math.max(0, viewportHeight - 80));
    const available = Math.max(80, viewportHeight - inset);
    const desiredTop = rect.height <= available
      ? inset + (available - rect.height) / 2
      : inset;
    const docTop = scroller.scrollTop() + rect.top - scrollerRect.top;
    return Math.max(0, Math.min(max, docTop - desiredTop));
  }
  function collectSegments(scroller) {
    const max = Math.max(0, scroller.scrollHeight() - scroller.clientHeight());
    if (max <= 0) return [];
    const names = labels();
    const raw = [{ kind: "top", target: 0 }];
    const video = findVideoTarget(scroller);
    if (video !== null) {
      const target = targetForVideo(scroller, video);
      if (target !== null) raw.push({ kind: "video", target, element: video });
    }
    const comments = findCommentsTarget(scroller, video);
    if (comments !== null) {
      raw.push({ kind: "comments", target: targetForElementTop(scroller, comments, topInset(scroller) + 12), element: comments });
    }
    raw.push({ kind: "bottom", target: max });
    const priority = { top: 0, video: 1, comments: 2, bottom: 3 };
    raw.sort((left, right) => left.target - right.target || priority[left.kind] - priority[right.kind]);
    const stops = [];
    for (const stop of raw) {
      stop.target = Math.max(0, Math.min(max, stop.target));
      if (stops.length > 0 && stop.target - stops[stops.length - 1].target < MIN_STOP_GAP) continue;
      stop.label = names[stop.kind];
      stops.push(stop);
    }
    return stops;
  }
  function step(direction, scroller) {
    const stops = collectSegments(scroller);
    if (stops.length === 0) return false;
    const current = scroller.scrollTop();
    let index = -1;
    if (direction > 0) {
      index = stops.findIndex((stop) => stop.target > current + SCROLL_TOLERANCE);
      if (index === -1) index = stops.length - 1;
    } else {
      for (let position = stops.length - 1; position >= 0; position -= 1) {
        if (stops[position].target < current - SCROLL_TOLERANCE) { index = position; break; }
      }
      if (index === -1) index = 0;
    }
    const stop = stops[index];
    scroller.setScrollTop(stop.target);
    showMessage(stop.label + " · " + (index + 1) + "/" + stops.length);
    if (stop.kind === "comments") scheduleBilibiliSortApply(false);
    return true;
  }

  let biliSortAppliedUrl = null;
  let biliSortRetryTimer = 0;
  let biliSortRetryCount = 0;
  let lastUrl = location.href;
  function isBilibili() { return /(^|\.)bilibili\.com$/i.test(location.hostname); }
  function getCommentSortPreference() {
    const value = readSetting(COMMENT_SORT_KEY, SORT_SITE);
    return value === SORT_HOT || value === SORT_TIME ? value : SORT_SITE;
  }
  function getBilibiliSortState() {
    const host = document.querySelector("bili-comments");
    const header = host && host.shadowRoot ? host.shadowRoot.querySelector("bili-comments-header-renderer") : null;
    const actions = header && header.shadowRoot ? header.shadowRoot.querySelector("#sort-actions") : null;
    if (actions !== null) {
      const buttons = [...actions.querySelectorAll("bili-text-button")].map((buttonHost) => {
        const inner = buttonHost.shadowRoot ? buttonHost.shadowRoot.querySelector("button") : null;
        return { host: buttonHost, target: inner || buttonHost, text: (buttonHost.textContent || "").trim() };
      });
      const className = String(actions.className || "");
      const current = /(?:^|\s)time(?:\s|$)/.test(className) ? SORT_TIME : /(?:^|\s)hot(?:\s|$)/.test(className) ? SORT_HOT : null;
      return { current, buttons };
    }
    const oldNav = document.querySelector(".comment-container .reply-header .nav-sort");
    if (oldNav !== null) {
      const className = String(oldNav.className || "");
      const current = /(?:^|\s)time(?:\s|$)/.test(className) ? SORT_TIME : /(?:^|\s)hot(?:\s|$)/.test(className) ? SORT_HOT : null;
      const buttons = [];
      const hot = oldNav.querySelector(".hot-sort");
      const time = oldNav.querySelector(".time-sort");
      if (hot !== null) buttons.push({ host: hot, target: hot, text: "最热" });
      if (time !== null) buttons.push({ host: time, target: time, text: "最新" });
      return { current, buttons };
    }
    return null;
  }
  function applyBilibiliSort(preference) {
    if (preference !== SORT_HOT && preference !== SORT_TIME) return true;
    const state = getBilibiliSortState();
    if (state === null) return false;
    if (state.current === preference) return true;
    const pattern = preference === SORT_HOT ? /最热|热门|hot/i : /最新|时间|time/i;
    const button = state.buttons.find((item) => pattern.test(item.text) || pattern.test(String(item.target.className || "")));
    if (button === undefined) return false;
    try { button.target.click(); } catch (error) { return false; }
    return true;
  }
  function scheduleBilibiliSortApply(force) {
    if (!isBilibili()) return;
    const preference = getCommentSortPreference();
    if (preference === SORT_SITE) return;
    if (!force && biliSortAppliedUrl === location.href) return;
    if (biliSortRetryTimer !== 0) clearTimeout(biliSortRetryTimer);
    biliSortRetryTimer = 0;
    biliSortRetryCount = 0;
    const targetUrl = location.href;
    const tick = () => {
      biliSortRetryTimer = 0;
      if (!isBilibili() || getCommentSortPreference() === SORT_SITE) return;
      if (location.href !== targetUrl) return;
      if (applyBilibiliSort(getCommentSortPreference())) {
        biliSortAppliedUrl = targetUrl;
        return;
      }
      biliSortRetryCount += 1;
      if (biliSortRetryCount < 20) biliSortRetryTimer = window.setTimeout(tick, 700);
    };
    tick();
  }
  function setCommentSortPreference(value) {
    const next = value === SORT_HOT || value === SORT_TIME ? value : SORT_SITE;
    writeSetting(COMMENT_SORT_KEY, next);
    biliSortAppliedUrl = null;
    const chinese = isChinese();
    const text = next === SORT_HOT
      ? (chinese ? "评论排序：最热" : "Comments: hot")
      : next === SORT_TIME
        ? (chinese ? "评论排序：按时间" : "Comments: newest")
        : (chinese ? "评论排序：跟随网站" : "Comments: site default");
    showMessage(text);
    if (next !== SORT_SITE) scheduleBilibiliSortApply(true);
    return next;
  }
  function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== "function" || !isBilibili()) return;
    GM_registerMenuCommand("B站评论排序：跟随网站", () => setCommentSortPreference(SORT_SITE));
    GM_registerMenuCommand("B站评论排序：最热", () => setCommentSortPreference(SORT_HOT));
    GM_registerMenuCommand("B站评论排序：按时间", () => setCommentSortPreference(SORT_TIME));
  }
  function watchBilibiliUrl() {
    if (!isBilibili()) return;
    window.setInterval(() => {
      if (location.href === lastUrl) return;
      lastUrl = location.href;
      biliSortAppliedUrl = null;
      scheduleBilibiliSortApply(false);
    }, 1000);
  }

  function jumpBy(direction) {
    const scroller = resolveDefaultScroller();
    if (scroller === null) return false;
    return step(direction, scroller);
  }
  function gotoKind(kind) {
    const scroller = resolveDefaultScroller();
    if (scroller === null) return false;
    const stops = collectSegments(scroller);
    const index = stops.findIndex((stop) => stop.kind === kind);
    if (index < 0) return false;
    const stop = stops[index];
    scroller.setScrollTop(stop.target);
    showMessage(stop.label + " · " + (index + 1) + "/" + stops.length);
    if (stop.kind === "comments") scheduleBilibiliSortApply(false);
    return true;
  }
  function currentSegment() {
    const scroller = resolveDefaultScroller();
    if (scroller === null) return null;
    const stops = collectSegments(scroller);
    if (stops.length === 0) return null;
    const current = scroller.scrollTop();
    let found = stops[0];
    for (const stop of stops) {
      if (stop.target <= current + SCROLL_TOLERANCE) found = stop;
      else break;
    }
    return { kind: found.kind, label: found.label, target: found.target, index: stops.indexOf(found), count: stops.length };
  }
  const api = {
    version: VERSION,
    segments() {
      const scroller = resolveDefaultScroller();
      if (scroller === null) return [];
      return collectSegments(scroller).map((stop, index) => ({ kind: stop.kind, label: stop.label, target: Math.round(stop.target), index }));
    },
    current: currentSegment,
    goto: gotoKind,
    next: () => jumpBy(1),
    previous: () => jumpBy(-1),
    getCommentSort: getCommentSortPreference,
    setCommentSort: setCommentSortPreference,
  };
  try { Object.defineProperty(pageWindow, "__PAGE_TURN__", { value: api, configurable: true }); } catch (error) { pageWindow.__PAGE_TURN__ = api; }

  let armed = false;
  let armedScroller = null;
  let armedPointerId = null;
  let suppressContextMenu = false;
  let accumulated = 0;
  let accumulatedAt = 0;
  function isIgnoredTarget(target) {
    return isElement(target) && target.closest(IGNORE_SELECTOR) !== null;
  }
  function normalizeWheelDelta(event, scroller) {
    const value = event.deltaY !== 0 ? event.deltaY : event.deltaX;
    if (value === 0) return 0;
    if (event.deltaMode === 1) return value * WHEEL_THRESHOLD;
    if (event.deltaMode === 2) return value * scroller.clientHeight();
    return value;
  }
  function disarm() {
    armed = false;
    armedScroller = null;
    armedPointerId = null;
    accumulated = 0;
    accumulatedAt = 0;
  }
  function onPointerDown(event) {
    suppressContextMenu = false;
    if (event.button !== 2) return;
    if (event.pointerType && event.pointerType !== "mouse" && event.pointerType !== "pen") return;
    if (event.ctrlKey || event.metaKey) return;
    if (document.fullscreenElement !== null) return;
    if (isIgnoredTarget(event.target)) return;
    const scroller = resolveScroller(event.target, event.clientX, event.clientY);
    if (scroller === null) return;
    armed = true;
    armedScroller = scroller;
    armedPointerId = event.pointerId;
    accumulated = 0;
    accumulatedAt = 0;
  }
  function onPointerUp(event) {
    if (!armed) return;
    if (event.pointerId !== armedPointerId) return;
    if (event.button !== undefined && event.button !== 2 && event.button !== -1) return;
    disarm();
  }
  function onWheel(event) {
    if (!armed || armedScroller === null) return;
    if (event.ctrlKey || event.metaKey) return;
    if (!scrollerAlive(armedScroller)) {
      const next = resolveScroller(event.target, event.clientX, event.clientY);
      if (next === null) { disarm(); return; }
      armedScroller = next;
    }
    const delta = normalizeWheelDelta(event, armedScroller);
    if (delta === 0) return;
    event.preventDefault();
    suppressContextMenu = true;
    const now = performance.now();
    if (now - accumulatedAt > WHEEL_IDLE_MS) accumulated = 0;
    accumulatedAt = now;
    if (accumulated !== 0 && Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
    accumulated += delta;
    if (Math.abs(accumulated) < WHEEL_THRESHOLD) return;
    const direction = accumulated > 0 ? 1 : -1;
    accumulated = 0;
    step(direction, armedScroller);
  }
  function onContextMenu(event) {
    if (!armed && !(suppressContextMenu && event.button === 2)) return;
    suppressContextMenu = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function onBlur(event) {
    if (event !== undefined && event.target !== window && event.target !== document) return;
    disarm();
  }
  function onVisibilityChange() {
    if (document.hidden) disarm();
  }
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("pointercancel", onPointerUp, true);
  window.addEventListener("wheel", onWheel, { capture: true, passive: false });
  window.addEventListener("contextmenu", onContextMenu, true);
  window.addEventListener("blur", onBlur, true);
  document.addEventListener("visibilitychange", onVisibilityChange);

  registerMenuCommands();
  if (isBilibili()) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => scheduleBilibiliSortApply(false), { once: true });
    } else {
      scheduleBilibiliSortApply(false);
    }
    watchBilibiliUrl();
  }
})();
