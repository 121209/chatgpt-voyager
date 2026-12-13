(function () {
  const APP_ID = "cgpt-question-rail";
  const USER_MESSAGE_SELECTOR = '[data-message-author-role="user"]';
  const SEARCH_UNIT_SELECTOR = "[data-chatgpt-search-unit-key], [data-content-search-unit-key]";
  const USER_ROLE_SELECTOR = '[data-message-author-role="user"], [data-turn="user"], [data-testid*="user-message" i], .user-message-bubble, [data-user-message-bubble="true"], [data-chatgpt-search-unit-key$=":user"], [data-content-search-unit-key$=":user"]';
  const ASSISTANT_ROLE_SELECTOR = '[data-message-author-role="assistant"], [data-turn="assistant"], [data-testid*="assistant-message" i], [data-chatgpt-search-unit-key$=":assistant"], [data-content-search-unit-key$=":assistant"]';
  const STRICT_CONVERSATION_TURN_SELECTOR = '[data-testid^="conversation-turn-"], [data-testid*="conversation-turn"]';
  const CONVERSATION_TURN_SELECTOR = `${STRICT_CONVERSATION_TURN_SELECTOR}, ${SEARCH_UNIT_SELECTOR}, article`;
  const USER_MESSAGE_CANDIDATE_SELECTOR = [
    USER_MESSAGE_SELECTOR,
    '[data-turn="user"]',
    '[data-user-message-bubble="true"]',
    '[data-chatgpt-search-unit-key$=":user"]',
    '[data-content-search-unit-key$=":user"]',
    '[data-testid*="user-message" i]',
    '[class*="user-message" i]',
    '[aria-label*="用户消息"]',
    '[aria-label*="your message" i]',
    '[aria-label*="message from you" i]'
  ].join(",");
  const SKIP_PDF_SELECTOR = [
    "[data-testid*='reasoning' i]", "[data-testid*='thinking' i]", "[data-testid*='thought' i]",
    "[aria-label*='思考']", "[aria-label*='推理']", "[aria-label*='thinking' i]", "[aria-label*='reasoning' i]",
    "[class*='reasoning' i]", "[class*='thinking' i]", "[class*='thought' i]"
  ].join(",");
  const SKIP_IMAGE_SELECTOR = `${SKIP_PDF_SELECTOR}, [data-testid*='copy' i], [aria-label*='复制'], [aria-label*='copy' i]`;
  const COMPOSER_OR_CQR_SELECTOR = `#${APP_ID}, form, textarea, input, [contenteditable="true"], [data-testid*="composer" i], [id*="composer" i]`;
  const OFFICIAL_NAV_CANDIDATE_SELECTOR = 'button, a, [role="button"], [role="link"], [aria-label], [title], [data-testid*="question" i], [data-testid*="prompt" i], [data-testid*="conversation" i], [data-testid*="nav" i]';
  const PDF_BLOCK_TAGS = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "DIV", "FIGURE", "FOOTER",
    "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "LI", "MAIN", "OL", "P", "PRE", "SECTION", "TABLE", "TR", "UL"
  ]);
  const IGNORED_QUESTION_TEXTS = new Set([
    "展开收起", "展开", "收起", "分享", "更多", "目录", "导出", "复制", "编辑", "删除", "重试", "重新生成",
    "新聊天", "搜索聊天", "项目", "正在思考", "思考中", "已思考", "正在推理", "推理中", "已推理", "反馈问题 / Report Issue"
  ]);
  const OFFICIAL_PREFIX_PATTERNS = [
    /^(?:go to|jump to|open|navigate to|scroll to|show)\s+(?:the\s+)?(?:user\s+)?(?:question|prompt|message)(?:\s+\d+(?:\s+of\s+\d+)?)?\s*[:：\-–—]\s*/i,
    /^(?:question|prompt|user message|message)\s*\d*(?:\s+of\s+\d+)?\s*[:：\-–—]\s*/i,
    /^(?:跳转到|打开|定位到|前往|查看)?\s*(?:第\s*)?\d+\s*(?:个|条)?\s*(?:问题|提问|用户消息)\s*[:：\-–—]?\s*/i,
    /^(?:问题|提问|用户消息)\s*\d+(?:\s*(?:\/|／)\s*\d+)?\s*[:：\-–—]?\s*/i
  ];
  const GITHUB_ISSUE_URL = "https://github.com/121209/chatgpt-voyager/issues/new/choose";
  const CQR_ANCHOR_VERSION = 2;
  const CQR_CACHE_VERSION = 3;
  const SEMANTIC_KEY_RE = /^(?:message:|search-unit:)/;
  const OVERVIEW_CACHE_LIMIT = 1024;
  const overviewCache = new Map();
  const GENERATED_PREFIX_RE = /^(?:thought(?: for|\s+\d)|thinking(?: for|\s+\d)|reasoning(?: for|\s+\d)|post\s+see new posts\s+conversation\b|see new posts\b|(?:chatgpt|regenerate|重新生成|read aloud|朗读|copy code|复制代码)$)/i;
  const GENERATED_ZH_RE = /^(?:正在|已)?(?:思考|推理)(?:中|完成)?(?:\d+(?:秒|分钟|小时|s|m|min|mins|sec|secs|seconds?))?(?:[>›….\-:：]*)?$/;
  const SOCIAL_POST_RE = /\b(?:reply|repost|quote|like|bookmark|share|translate post|view on x|show more|show less)\b/i;
  const SOCIAL_META_RE = /\b(?:post|conversation|followers?|following|@[\w-]+)\b/i;

  let rail = null;
  let directory = null;
  let directoryButton = null;
  let directoryButtonTrigger = null;
  let questions = [];
  let observer = null;
  let scrollTimer = null;
  let mutationTimer = null;
  let urlTimer = null;
  let chatScrollContainer = null;
  let observedScrollContainer = null;
  let activeQuestionId = null;
  let searchQuery = "";
  let activeTab = "directory";
  let exportMode = "questions";
  let exportSelectionReady = false;
  let selectedMessageKeys = new Set();
  let knownMessageKeys = new Set();
  let exportQuestionSelectionReady = false;
  let selectedQuestionKeys = new Set();
  let knownQuestionExportKeys = new Set();
  let lastOfficialNavigationSync = { candidateCount: 0, readableCount: 0, importedCount: 0 };
  let hideDirectoryButtonTimer = null;
  let directoryResizeState = null;
  let currentConversationId = "";
  let ephemeralConversationId = createEphemeralConversationId();
  let ephemeralFirstQuestionHash = "";
  let lastLocationHref = location.href;
  let isHydratingQuestions = false;
  let isRealtimeCaptureEnabled = true;
  let isCapturingFullConversation = false;
  let cancelFullConversationCapture = false;
  let captureCompleted = false;
  let captureStatusMessage = "";
  let activeFullScanOrder = null;
  let activeFullScanOrderSet = null;
  let lastRenderedQuestionSignature = "";
  let lastChatScrollTop = null;
  let lastCaptureStatusRenderAt = 0;
  let activeLocateToken = 0;
  let isLocatingQuestion = false;
  let capturePreemptedByLocate = false;
  let cacheLoadToken = 0;
  let autoCollectTimer = null;
  let autoCollectAttemptedConvId = "";
  let exitedConversationGuard = null;
  let conversationSwitchedAt = 0;
  let activeIdentityIndex = null;
  let cacheWriteChain = Promise.resolve();

  const isStrongElementKey = (key) => SEMANTIC_KEY_RE.test(String(key || ""));

  const isFiniteNumber = (v) => typeof v === "number" && Number.isFinite(v);
  const clampNumber = (v, min, max) => Math.min(max, Math.max(min, v));
  const delay = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
  const uniqueElements = (els) => Array.from(new Set(els.filter(Boolean)));
  const normalizeQuestionText = (text) => String(text || "").trim().replace(/\s+/g, " ");
  const shortQuestionText = (text) => {
    const n = normalizeQuestionText(text);
    return n.length > 88 ? `${n.slice(0, 85)}...` : n;
  };
  const escapeHtml = (text) => window.CQRFormulaClipboard?.escapeHtml
    ? window.CQRFormulaClipboard.escapeHtml(text)
    : String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  function hashQuestionText(text) {
    const normalized = normalizeQuestionText(text).slice(0, 300);
    let hash = 5381;
    for (let i = 0; i < normalized.length; i += 1) {
      hash = ((hash << 5) + hash) ^ normalized.charCodeAt(i);
    }
    return `q${(hash >>> 0).toString(36)}`;
  }

  function hashFullQuestionText(text) {
    const normalized = normalizeQuestionText(text);
    let hash = 2166136261;
    for (let i = 0; i < normalized.length; i += 1) {
      hash ^= normalized.charCodeAt(i);
      hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
    }
    return `f${(hash >>> 0).toString(36)}`;
  }

  function getMessageText(node) {
    return (node.innerText || node.textContent || "").replace(/\s+/g, " ").trim();
  }

  function isDirectoryInteractiveTarget(target) {
    const el = target instanceof Element ? target : target?.parentElement;
    return Boolean(el?.closest("button, input, textarea, select, a, label, .cqr-resize-handle, .cqr-directory-list, .cqr-export-list"));
  }

  function isElementVisible(element) {
    if (!(element instanceof Element)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function isInsideComposerOrCqr(element) {
    return Boolean(element.closest(COMPOSER_OR_CQR_SELECTOR));
  }

  function getConversationTurn(element) {
    let cur = element;
    let fallback = null;
    while (cur && cur.nodeType === 1) {
      if (cur.getAttribute("data-chatgpt-search-unit-key") !== null) return cur;
      if (!fallback && (cur.tagName === "ARTICLE"
        || cur.getAttribute("data-content-search-unit-key") !== null
        || (cur.getAttribute("data-testid") || "").includes("conversation-turn"))) {
        fallback = cur;
      }
      cur = cur.parentElement;
    }
    return fallback || element;
  }

  function getSemanticMessageKey(node) {
    const unit = node.closest("[data-chatgpt-search-unit-key]") || node.closest(SEARCH_UNIT_SELECTOR);
    if (!unit) return "";
    const messageId = (unit.getAttribute("data-chatgpt-search-message-ids") || "").trim().split(/\s+/)[0];
    if (messageId) return `message:${messageId}`;
    const key = unit.getAttribute("data-chatgpt-search-unit-key") || unit.getAttribute("data-content-search-unit-key");
    return key ? `search-unit:${key}` : "";
  }

  function isStrictConversationTurn(element) {
    return element instanceof Element && element.matches(STRICT_CONVERSATION_TURN_SELECTOR);
  }

  function getConversationTurnNumber(element) {
    const turn = element instanceof Element
      ? (isStrictConversationTurn(element) ? element : element.closest(STRICT_CONVERSATION_TURN_SELECTOR))
      : null;
    const match = (turn?.getAttribute("data-testid") || "").match(/conversation-turn-(\d+)/i);
    return match ? Number(match[1]) : null;
  }

  function hasExplicitUserMarker(element) {
    return element instanceof Element && (element.matches(USER_ROLE_SELECTOR) || Boolean(element.querySelector(USER_ROLE_SELECTOR)));
  }

  function hasExplicitAssistantMarker(element) {
    return element instanceof Element && (element.matches(ASSISTANT_ROLE_SELECTOR) || Boolean(element.querySelector(ASSISTANT_ROLE_SELECTOR)));
  }

  function looksLikeGeneratedContent(text) {
    const normalized = normalizeQuestionText(text);
    if (!normalized) return true;
    const ch = normalized.charCodeAt(0);
    if (ch === 84 || ch === 116 || ch === 82 || ch === 114 || ch === 80 || ch === 112 || ch === 83 || ch === 115 || ch === 67 || ch === 99 || ch > 127) {
      if (GENERATED_PREFIX_RE.test(normalized)) return true;
      if (ch > 127 && normalized.length <= 40 && GENERATED_ZH_RE.test(normalized.replace(/\s+/g, ""))) return true;
    }
    if (normalized.indexOf("@") !== -1 || SOCIAL_META_RE.test(normalized)) {
      if (SOCIAL_POST_RE.test(normalized) && SOCIAL_META_RE.test(normalized)) return true;
      const lower = normalized.toLowerCase();
      if (lower.includes("conversation") && /@\w/.test(lower) && /\bpost\b/.test(lower)) return true;
    }
    return false;
  }

  function isIgnoredQuestionText(text) {
    const normalized = normalizeQuestionText(text);
    if (!normalized || IGNORED_QUESTION_TEXTS.has(normalized)) return true;
    if (/^(?:反馈问题\s*\/\s*Report Issue|Report Issue)$/i.test(normalized)) return true;
    return looksLikeGeneratedContent(normalized);
  }

  function shouldSkipPdfElement(element) {
    if (element.matches("button, [role='button'], svg, style, script")) return true;
    if (element.matches(SKIP_PDF_SELECTOR) || element.closest(SKIP_PDF_SELECTOR)) return true;
    const raw = element.textContent || "";
    if (raw.length > 80) return false;
    const compact = raw.replace(/\s+/g, "");
    return /^(已)?思考(中|完成)?(.*)?(展开|收起)?$/.test(compact) || /^(展开|收起)$/.test(compact);
  }

  function looksLikeAssistantTurn(turn) {
    if (!(turn instanceof Element) || hasExplicitUserMarker(turn)) return false;
    if (hasExplicitAssistantMarker(turn)) return true;
    if (Array.from(turn.querySelectorAll(".markdown, .prose"))
      .some((body) => !isInsideComposerOrCqr(body) && !shouldSkipPdfElement(body))) return true;
    return looksLikeGeneratedContent(turn.innerText || turn.textContent || "");
  }

  function looksLikeUserMessageElement(element) {
    if (!(element instanceof Element) || isInsideComposerOrCqr(element)) return false;
    if (element.closest(ASSISTANT_ROLE_SELECTOR)) return false;
    const explicitUser = element.matches(USER_ROLE_SELECTOR);
    if (!explicitUser && !isElementVisible(element)) return false;
    if (explicitUser && element.hidden) return false;
    const text = getMessageText(element);
    if (!text || isIgnoredQuestionText(text)) return false;

    const turn = getConversationTurn(element);
    if (looksLikeAssistantTurn(turn)) return false;
    if (explicitUser) return true;

    const className = String(element.className || "");
    const testId = element.getAttribute("data-testid") || "";
    const ariaLabel = element.getAttribute("aria-label") || "";
    return /user-message/i.test(testId)
      || /user-message|user.*bubble|message.*user/i.test(className)
      || /message from you|your message|用户消息|你发送的消息/i.test(ariaLabel)
      || hasExplicitUserMarker(turn);
  }

  function findRightAlignedUserBubble(turn) {
    if (!(turn instanceof Element) || looksLikeAssistantTurn(turn)) return null;
    let best = null;
    let bestScore = -Infinity;
    const winW = window.innerWidth || 1200;

    for (const element of turn.querySelectorAll("div, p")) {
      if (isInsideComposerOrCqr(element) || element.closest(ASSISTANT_ROLE_SELECTOR)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 24 || rect.height < 18) continue;
      if (rect.left <= winW * 0.36 && rect.right <= winW * 0.68) continue;
      const text = getMessageText(element);
      if (!text || text.length > 3000 || isIgnoredQuestionText(text)) continue;
      const score = rect.left + (rect.right / winW) * 100 - text.length * 0.02;
      if (score > bestScore) {
        bestScore = score;
        best = element;
      }
    }
    return best;
  }

  function isLikelyUserTurn(turn) {
    if (!(turn instanceof Element)) return false;
    if (hasExplicitUserMarker(turn)) return true;
    if (looksLikeAssistantTurn(turn)) return false;
    return Boolean(findRightAlignedUserBubble(turn));
  }

  function resolveUserMessageElementFromTurn(turn) {
    if (!(turn instanceof Element)) return null;
    return turn.querySelector('[data-user-message-bubble="true"]')
      || (turn.matches('[data-user-message-bubble="true"]') ? turn : null)
      || turn.querySelector(USER_MESSAGE_SELECTOR)
      || turn.querySelector('[data-testid*="user-message" i]')
      || turn.querySelector('[class*="user-message" i]')
      || Array.from(turn.querySelectorAll('[aria-label*="用户消息"], [aria-label*="your message" i], [aria-label*="message from you" i], [class*="user"]'))
        .find(looksLikeUserMessageElement)
      || (turn.matches(USER_ROLE_SELECTOR)
        ? turn.querySelector(".user-message-bubble, .whitespace-pre-wrap") || turn
        : findRightAlignedUserBubble(turn));
  }

  // O(N) grouped-by-turn nested element pruning (was O(N^2) with innerText reflows)
  function filterNestedUserMessages(elements) {
    const unique = uniqueElements(elements).filter((el) => el instanceof Element);
    if (unique.length <= 1) return unique;

    const textLen = new Map();
    const byTurn = new Map();
    for (const el of unique) {
      const turn = getConversationTurn(el);
      let group = byTurn.get(turn);
      if (!group) {
        group = [];
        byTurn.set(turn, group);
      }
      group.push(el);
    }

    const getLen = (el) => {
      let len = textLen.get(el);
      if (len === undefined) {
        len = getMessageText(el).length;
        textLen.set(el, len);
      }
      return len;
    };

    const result = [];
    for (const group of byTurn.values()) {
      if (group.length === 1) {
        result.push(group[0]);
        continue;
      }
      for (const el of group) {
        const elThreshold = Math.max(1, getLen(el) * 0.45);
        const wrapsChild = group.some((other) => other !== el && el.contains(other) && getLen(other) >= elThreshold);
        if (!wrapsChild) result.push(el);
      }
    }
    return result;
  }

  function scoreUserMessageCandidate(element, text) {
    const className = String(element.className || "");
    const testId = element.getAttribute("data-testid") || "";
    const role = element.getAttribute("data-message-author-role") || "";
    const aria = element.getAttribute("aria-label") || "";
    let score = 0;
    if (role === "user") score += 100;
    if (/user-message/i.test(testId)) score += 80;
    if (/user-message|message.*user/i.test(className)) score += 50;
    if (/用户消息|your message|message from you/i.test(aria)) score += 45;
    if (text.length > 0) score += Math.min(40, text.length / 8);
    if (text.length > 1200) score -= 30;
    if (element.querySelector(USER_MESSAGE_CANDIDATE_SELECTOR)) score -= 12;
    return score;
  }

  function getUserMessageDedupeKey(element, text, rect) {
    const semanticKey = getSemanticMessageKey(element);
    if (semanticKey) return semanticKey;
    const strictTurn = element.closest(STRICT_CONVERSATION_TURN_SELECTOR);
    if (strictTurn) {
      const testId = strictTurn.getAttribute("data-testid") || "";
      if (testId) return `turn:${testId}`;
    }
    return `pos:${hashQuestionText(text)}:${Math.round(rect.top / 36)}`;
  }

  function dedupeUserMessages(elements) {
    const grouped = new Map();
    for (const element of filterNestedUserMessages(elements)) {
      const text = getMessageText(element);
      if (!text) continue;
      const rect = element.getBoundingClientRect();
      const key = getUserMessageDedupeKey(element, text, rect);
      const score = scoreUserMessageCandidate(element, text);
      const current = grouped.get(key);
      if (!current || score > current.score) {
        grouped.set(key, { element, score, top: rect.top });
      }
    }
    return Array.from(grouped.values()).sort((a, b) => a.top - b.top).map((x) => x.element);
  }

  function getUserMessages() {
    const strictTurns = Array.from(document.querySelectorAll(STRICT_CONVERSATION_TURN_SELECTOR));
    const turnNodes = strictTurns.length > 0 ? strictTurns : Array.from(document.querySelectorAll(CONVERSATION_TURN_SELECTOR));
    const turnMatches = turnNodes
      .filter((turn) => !turn.closest(`#${APP_ID}`) && isLikelyUserTurn(turn))
      .map(resolveUserMessageElementFromTurn)
      .filter(Boolean);

    const directMatches = Array.from(document.querySelectorAll(USER_MESSAGE_CANDIDATE_SELECTOR))
      .filter(looksLikeUserMessageElement);

    return dedupeUserMessages([
      ...turnMatches,
      ...directMatches.map((node) => node.matches(`[data-turn="user"], ${SEARCH_UNIT_SELECTOR}`) ? resolveUserMessageElementFromTurn(node) : node)
    ]).filter((node) => !node.closest(`#${APP_ID}`) && !isInsideComposerOrCqr(node) && !looksLikeAssistantTurn(getConversationTurn(node)));
  }

  const getQuestionScrollTarget = (node) => node instanceof Element ? (node.closest(CONVERSATION_TURN_SELECTOR) || node) : node;

  function createEphemeralConversationId() {
    return `new-chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function getPersistentConversationIdFromUrl() {
    const match = location.pathname.match(/\/c\/([^/?#]+)/);
    return match ? match[1] : "";
  }

  const isUnsavedConversationUrl = () => !getPersistentConversationIdFromUrl();
  const getConversationIdFromUrl = () => getPersistentConversationIdFromUrl() || ephemeralConversationId;
  const questionCacheKey = (conversationId) => `cqr_questions_v3_${conversationId}`;
  const questionCacheBackupKey = (conversationId) => `cqr_questions_v3_backup_${conversationId}`;

  function getQuestionIdConversationId(questionId) {
    const value = String(questionId || "");
    const sep = value.indexOf(":");
    return sep > 0 ? value.slice(0, sep) : "";
  }

  function questionBelongsToConversation(question, conversationId, { allowUnknown = true } = {}) {
    if (!question || !conversationId) return false;
    if (question.conversationId) return question.conversationId === conversationId;
    const idConv = getQuestionIdConversationId(question.id);
    return idConv ? idConv === conversationId : allowUnknown;
  }

  const filterQuestionsForConversation = (items = [], conversationId = currentConversationId) =>
    items.filter((q) => questionBelongsToConversation(q, conversationId));

  function getQuestionOrderKey(question) {
    if (Number.isFinite(question?.turnNumber)) return `turn:${question.turnNumber}`;
    if (question?.elementKey) return `element:${question.elementKey}`;
    if (question?.id) return `id:${question.id}`;
    const text = normalizeQuestionText(question?.text);
    return text ? `exact:${question?.exactHash || hashFullQuestionText(text)}` : "";
  }

  function buildQuestionIdentityIndex(items) {
    const index = {
      byTurn: new Map(),
      byId: new Map(),
      byElementKey: new Map(),
      byExactHash: new Map(),
      legacyByText: new Map()
    };
    for (const q of items) indexQuestion(index, q);
    return index;
  }

  function indexQuestion(index, q) {
    if (Number.isFinite(q.turnNumber) && !index.byTurn.has(q.turnNumber)) index.byTurn.set(q.turnNumber, q);
    if (q.id && !index.byId.has(q.id)) index.byId.set(q.id, q);
    if (q.elementKey && !index.byElementKey.has(q.elementKey)) index.byElementKey.set(q.elementKey, q);
    const normText = normalizeQuestionText(q.text);
    if (normText) {
      const eh = q.exactHash || hashFullQuestionText(normText);
      let list = index.byExactHash.get(eh);
      if (!list) { list = []; index.byExactHash.set(eh, list); }
      list.push(q);
      if (!Number.isFinite(q.turnNumber) && !SEMANTIC_KEY_RE.test(q.elementKey || "")) {
        let leg = index.legacyByText.get(normText);
        if (!leg) { leg = []; index.legacyByText.set(normText, leg); }
        leg.push(q);
      }
    }
  }

  function createEl(tag, className, text, attrs) {
    const node = document.createElement(tag);
    if (tag === "button") node.type = "button";
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "style") node.style.cssText = v;
        else if (k === "onClick") node.addEventListener("click", v);
        else node.setAttribute(k, String(v));
      }
    }
    return node;
  }

  function findQuestionByStableIdentity(items, targetQuestion) {
    if (!targetQuestion) return null;
    const targetHasTurn = Number.isFinite(targetQuestion.turnNumber);
    const targetStrong = isStrongElementKey(targetQuestion.elementKey);
    const index = activeIdentityIndex;
    const turnFree = (question) => !targetHasTurn || !Number.isFinite(question.turnNumber);

    if (targetHasTurn) {
      const byTurn = index ? index.byTurn.get(targetQuestion.turnNumber) : items.find((question) => question.turnNumber === targetQuestion.turnNumber);
      if (byTurn) return byTurn;
    }
    if (targetQuestion.id) {
      const byId = index ? index.byId.get(targetQuestion.id) : items.find((question) => question.id === targetQuestion.id && (!targetHasTurn || !Number.isFinite(question.turnNumber)));
      if (byId && turnFree(byId)) return byId;
    }
    if (targetQuestion.elementKey) {
      const byKey = index ? index.byElementKey.get(targetQuestion.elementKey) : items.find((question) => question.elementKey === targetQuestion.elementKey && (!targetHasTurn || !Number.isFinite(question.turnNumber)));
      if (byKey && turnFree(byKey)) return byKey;
    }
    const text = normalizeQuestionText(targetQuestion.text);
    if (!text) return null;
    const exactHash = targetQuestion.exactHash || hashFullQuestionText(text);
    const pool = index ? (index.byExactHash.get(exactHash) || []) : items.filter((q) => (q.exactHash || hashFullQuestionText(q.text)) === exactHash);

    // Allow matching unloaded cached/official-nav items when at least one side has a weak key
    const candidates = pool.filter((q) => {
      if (q.loaded) return false;
      if (targetHasTurn && Number.isFinite(q.turnNumber)) return false;
      if (targetStrong && isStrongElementKey(q.elementKey) && targetQuestion.elementKey !== q.elementKey) return false;
      return true;
    });
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1 && isFiniteNumber(targetQuestion.anchorTop)) {
      let best = null;
      let bestDist = 420;
      for (const c of candidates) {
        if (!isFiniteNumber(c.anchorTop)) continue;
        const d = Math.abs(c.anchorTop - targetQuestion.anchorTop);
        if (d < bestDist) { bestDist = d; best = c; }
      }
      if (best) return best;
    }
    return null;
  }

  function hasReliableQuestionAnchor(question) {
    if (question?.anchorVersion !== CQR_ANCHOR_VERSION) return false;
    return isFiniteNumber(question.anchorTop)
      || isFiniteNumber(question.anchorRatio)
      || isFiniteNumber(question.anchorTargetScrollTop)
      || isFiniteNumber(question.anchorTargetRatio)
      || isFiniteNumber(question.anchorScrollRatio)
      || isFiniteNumber(question.anchorScrollTop);
  }

  const isQuestionNavigable = (question) => Boolean(question.loaded && question.element) || hasReliableQuestionAnchor(question);

  function getSerializedQuestionKey(question) {
    const text = normalizeQuestionText(question?.text);
    if (!text) return "";
    if (Number.isFinite(question?.turnNumber)) return `turn:${question.turnNumber}`;
    if (question?.id) return `id:${question.id}`;
    if (question?.elementKey) return `element:${question.elementKey}`;
    return `exact:${question.exactHash || hashFullQuestionText(text)}`;
  }

  function pickAnchorFields(source) {
    return {
      anchorTop: isFiniteNumber(source?.anchorTop) ? source.anchorTop : null,
      anchorScrollTop: isFiniteNumber(source?.anchorScrollTop) ? source.anchorScrollTop : null,
      anchorTargetScrollTop: isFiniteNumber(source?.anchorTargetScrollTop) ? source.anchorTargetScrollTop : null,
      anchorScrollHeight: isFiniteNumber(source?.anchorScrollHeight) ? source.anchorScrollHeight : null,
      anchorClientHeight: isFiniteNumber(source?.anchorClientHeight) ? source.anchorClientHeight : null,
      anchorRatio: isFiniteNumber(source?.anchorRatio) ? source.anchorRatio : null,
      anchorTargetRatio: isFiniteNumber(source?.anchorTargetRatio) ? source.anchorTargetRatio : null,
      anchorScrollRatio: isFiniteNumber(source?.anchorScrollRatio) ? source.anchorScrollRatio : null,
      anchorViewportOffset: isFiniteNumber(source?.anchorViewportOffset) ? source.anchorViewportOffset : null,
      anchorVersion: source?.anchorVersion || null
    };
  }

  function serializeQuestion(q) {
    return {
      id: q.id,
      conversationId: q.conversationId,
      index: q.index,
      text: q.text,
      shortText: q.shortText,
      hash: q.hash || hashQuestionText(q.text),
      exactHash: q.exactHash || hashFullQuestionText(q.text),
      elementKey: q.elementKey,
      turnNumber: Number.isFinite(q.turnNumber) ? q.turnNumber : null,
      ...pickAnchorFields(q),
      source: q.source || null,
      officialNavIndex: Number.isFinite(q.officialNavIndex) ? q.officialNavIndex : null,
      firstSeenAt: q.firstSeenAt,
      lastSeenAt: q.lastSeenAt,
      loaded: Boolean(q.loaded)
    };
  }

  function hydrateCachedQuestion(q, index, conversationId) {
    const text = normalizeQuestionText(q.text);
    const hash = q.hash || hashQuestionText(text);
    const exactHash = q.exactHash || hashFullQuestionText(text);
    return {
      id: q.id || `${conversationId}:${hash}:${index + 1}`,
      conversationId,
      index: index + 1,
      text,
      shortText: q.shortText || shortQuestionText(text),
      hash,
      exactHash,
      element: null,
      elementKey: q.elementKey || hash,
      turnNumber: Number.isFinite(q.turnNumber) ? q.turnNumber : null,
      ...pickAnchorFields(q),
      source: q.source || null,
      officialNavIndex: Number.isFinite(q.officialNavIndex) ? q.officialNavIndex : null,
      firstSeenAt: q.firstSeenAt || Date.now(),
      lastSeenAt: q.lastSeenAt || Date.now(),
      loaded: false
    };
  }

  function parseQuestionCache(raw) {
    if (!raw) return null;
    try { return typeof raw === "string" ? JSON.parse(raw) : raw; } catch { return null; }
  }

  function sanitizeQuestionCache(cache, conversationId) {
    if (!cache) return null;
    if (cache.cacheVersion && cache.cacheVersion !== CQR_CACHE_VERSION) return null;
    if (cache.conversationId && cache.conversationId !== conversationId) return null;
    return {
      ...cache,
      conversationId,
      questions: Array.isArray(cache.questions)
        ? cache.questions.filter((q) => questionBelongsToConversation(q, conversationId, { allowUnknown: false }))
        : []
    };
  }

  function chooseBestQuestionCache(caches, conversationId = currentConversationId) {
    let best = null;
    let bestCount = -1;
    for (const raw of caches) {
      const cache = sanitizeQuestionCache(raw, conversationId);
      if (!cache) continue;
      const count = cache.questions.filter((q) => q?.text && !isIgnoredQuestionText(q.text)).length;
      if (count > bestCount || (count === bestCount && (cache.updatedAt || 0) > (best?.updatedAt || 0))) {
        best = cache;
        bestCount = count;
      }
    }
    return best;
  }

  function mergeSerializedQuestionLists(existingQuestions = [], incomingQuestions = [], conversationId = currentConversationId) {
    const merged = [];
    const byKey = new Map();

    for (const [sourceIndex, question] of [...existingQuestions, ...incomingQuestions].entries()) {
      if (!questionBelongsToConversation(question, conversationId, { allowUnknown: false })) continue;
      const text = normalizeQuestionText(question?.text);
      if (!text || isIgnoredQuestionText(text)) continue;
      const hash = question?.hash || hashQuestionText(text);
      const exactHash = question?.exactHash || hashFullQuestionText(text);
      const normalized = {
        ...question,
        id: question?.id || `${conversationId}:${hash}:${sourceIndex + 1}`,
        conversationId,
        index: Number.isFinite(question?.index) ? question.index : sourceIndex + 1,
        text,
        shortText: question?.shortText || shortQuestionText(text),
        hash,
        exactHash,
        element: null,
        loaded: Boolean(question?.loaded)
      };
      const key = getSerializedQuestionKey(normalized);
      if (!key) continue;

      const idx = byKey.get(key);
      if (idx === undefined) {
        byKey.set(key, merged.length);
        merged.push(normalized);
      } else {
        const existing = merged[idx];
        const preferIncoming = normalized.loaded || hasReliableQuestionAnchor(normalized) || !hasReliableQuestionAnchor(existing);
        merged[idx] = {
          ...existing,
          ...normalized,
          id: existing.id || normalized.id,
          conversationId: normalized.conversationId || existing.conversationId,
          firstSeenAt: existing.firstSeenAt || normalized.firstSeenAt,
          lastSeenAt: Math.max(existing.lastSeenAt || 0, normalized.lastSeenAt || 0),
          loaded: Boolean(normalized.loaded),
          element: null,
          ...pickAnchorFields(preferIncoming ? normalized : existing)
        };
      }
    }
    return dedupeQuestionsByTurnNumber(merged);
  }

  function readLocalQuestionCacheSync(conversationId) {
    if (!conversationId || conversationId.startsWith("new-chat-")) return null;
    try {
      const key = questionCacheKey(conversationId);
      const backupKey = questionCacheBackupKey(conversationId);
      return chooseBestQuestionCache([
        parseQuestionCache(localStorage.getItem(key)),
        parseQuestionCache(localStorage.getItem(backupKey))
      ], conversationId);
    } catch {
      return null;
    }
  }

  async function readQuestionCache(conversationId) {
    if (!conversationId || conversationId.startsWith("new-chat-")) return null;
    const key = questionCacheKey(conversationId);
    const backupKey = questionCacheBackupKey(conversationId);
    const candidates = [];
    try {
      candidates.push(parseQuestionCache(localStorage.getItem(key)), parseQuestionCache(localStorage.getItem(backupKey)));
      if (window.ChatGPTVoyagerStore?.get) {
        const res = await window.ChatGPTVoyagerStore.get([key, backupKey]);
        candidates.push(parseQuestionCache(res?.[key]), parseQuestionCache(res?.[backupKey]));
      }
      return chooseBestQuestionCache(candidates, conversationId);
    } catch {
      return chooseBestQuestionCache(candidates, conversationId);
    }
  }

  function writeQuestionCache(conversationId, { replace = false } = {}) {
    if (!conversationId || conversationId.startsWith("new-chat-")) return Promise.resolve();
    cacheWriteChain = cacheWriteChain.then(async () => {
      if (conversationId !== currentConversationId || conversationId !== getConversationIdFromUrl()) return;
      const key = questionCacheKey(conversationId);
      const backupKey = questionCacheBackupKey(conversationId);
      const serialized = filterQuestionsForConversation(questions, conversationId)
        .map((q) => serializeQuestion({ ...q, conversationId }));
      const existingCache = replace ? null : await readQuestionCache(conversationId);
      if (conversationId !== currentConversationId || conversationId !== getConversationIdFromUrl()) return;

      const payload = {
        cacheVersion: CQR_CACHE_VERSION,
        conversationId,
        updatedAt: Date.now(),
        captureCompleted: Boolean(captureCompleted || existingCache?.captureCompleted || existingCache?.fullScanCompleted),
        questions: replace
          ? dedupeQuestionsByTurnNumber(serialized)
          : mergeSerializedQuestionLists(existingCache?.questions || [], serialized, conversationId)
      };
      try {
        if (window.ChatGPTVoyagerStore?.set) {
          await window.ChatGPTVoyagerStore.set({ [key]: payload, [backupKey]: payload });
        }
        const json = JSON.stringify(payload);
        localStorage.setItem(key, json);
        try { localStorage.setItem(backupKey, json); } catch { /* ignore backup quota overflow */ }
      } catch {
        // Storage quota or restricted context; in-memory index remains intact.
      }
    }).catch(() => {});
    return cacheWriteChain;
  }

  const reindexQuestions = (items) => items.map((q, i) => ({ ...q, index: i + 1 }));
  const getQuestionKeepScore = (q) =>
    (q.loaded ? 1e9 : 0) + (hasReliableQuestionAnchor(q) ? 1e6 : 0) + (Number.isFinite(q.lastSeenAt) ? q.lastSeenAt : 0);

  function dedupeQuestionsByTurnNumber(items) {
    const output = [];
    const turnIndex = new Map();
    for (const q of items) {
      if (!Number.isFinite(q.turnNumber)) { output.push(q); continue; }
      const existingIdx = turnIndex.get(q.turnNumber);
      if (existingIdx === undefined) {
        turnIndex.set(q.turnNumber, output.length);
        output.push(q);
      } else if (getQuestionKeepScore(q) >= getQuestionKeepScore(output[existingIdx])) {
        output[existingIdx] = q;
      }
    }
    return reindexQuestions(output);
  }

  function pruneQuestionsMissingFromScannedTurnWindow(items, scannedQuestions) {
    const scannedTurns = scannedQuestions.map((q) => q.turnNumber).filter(Number.isFinite);
    if (scannedTurns.length < 3) return items;
    const minTurn = Math.min(...scannedTurns);
    const maxTurn = Math.max(...scannedTurns);
    const turnSet = new Set(scannedTurns);
    return items.filter((q) => !Number.isFinite(q.turnNumber) || q.loaded || q.turnNumber < minTurn || q.turnNumber > maxTurn || turnSet.has(q.turnNumber));
  }

  function mergeQuestionIndex(oldQuestions, newlyScannedQuestions, scanContext = {}) {
    const now = Date.now();
    const merged = oldQuestions
      .filter((q) => !isIgnoredQuestionText(q.text) && questionBelongsToConversation(q, currentConversationId, { allowUnknown: false }))
      .map((q, i) => ({ ...q, hash: q.hash || hashQuestionText(q.text), exactHash: q.exactHash || hashFullQuestionText(q.text), index: i + 1, element: null, loaded: false }));

    const index = buildQuestionIdentityIndex(merged);
    const matchedTargets = new Array(newlyScannedQuestions.length);
    const toInsert = [];

    activeIdentityIndex = index;
    try {
      newlyScannedQuestions.forEach((question, scannedIndex) => {
        if (question.conversationId && question.conversationId !== currentConversationId) return;
        const text = normalizeQuestionText(question.text);
        if (!text || isIgnoredQuestionText(text)) return;
        const hash = question.hash || hashQuestionText(text);
        const exactHash = question.exactHash || hashFullQuestionText(text);
        const existing = findQuestionByStableIdentity(merged, question);

        if (existing) {
          Object.assign(existing, {
            conversationId: currentConversationId, text, shortText: shortQuestionText(text), hash, exactHash,
            element: question.element, elementKey: question.elementKey || hash,
            turnNumber: Number.isFinite(question.turnNumber) ? question.turnNumber : existing.turnNumber,
            lastSeenAt: now, loaded: true
          }, pickAnchorFields(question));
          indexQuestion(index, existing);
          matchedTargets[scannedIndex] = existing;
          return;
        }

        const next = {
          id: `${currentConversationId}:${hash}:${now.toString(36)}-${scannedIndex}`,
          conversationId: currentConversationId, index: 0, text, shortText: shortQuestionText(text), hash, exactHash,
          element: question.element, elementKey: question.elementKey || hash,
          turnNumber: Number.isFinite(question.turnNumber) ? question.turnNumber : null,
          ...pickAnchorFields(question), firstSeenAt: now, lastSeenAt: now, loaded: true
        };
        indexQuestion(index, next);
        matchedTargets[scannedIndex] = next;
        toInsert.push({ scannedIndex, item: next });
      });
    } finally {
      activeIdentityIndex = null;
    }

    if (toInsert.length > 0) {
      const posOf = new Map(merged.map((q, i) => [q, i]));
      const beforeAnchor = new Map(), afterAnchor = new Map(), head = [], tail = [];
      const prevExisting = new Array(matchedTargets.length).fill(null);
      const nextExisting = new Array(matchedTargets.length).fill(null);
      for (let i = 0, last = null; i < matchedTargets.length; i += 1) {
        if (matchedTargets[i] && posOf.has(matchedTargets[i])) last = matchedTargets[i];
        else prevExisting[i] = last;
      }
      for (let i = matchedTargets.length - 1, next = null; i >= 0; i -= 1) {
        if (matchedTargets[i] && posOf.has(matchedTargets[i])) next = matchedTargets[i];
        else nextExisting[i] = next;
      }
      const pushMap = (map, k, v) => { const a = map.get(k); if (a) a.push(v); else map.set(k, [v]); };
      for (const { scannedIndex, item } of toInsert) {
        if (prevExisting[scannedIndex]) pushMap(afterAnchor, prevExisting[scannedIndex], item);
        else if (nextExisting[scannedIndex]) pushMap(beforeAnchor, nextExisting[scannedIndex], item);
        else (scanContext?.isNearTop ? head : tail).push(item);
      }
      const rebuilt = [...head];
      for (const q of merged) {
        if (beforeAnchor.has(q)) rebuilt.push(...beforeAnchor.get(q));
        rebuilt.push(q);
        if (afterAnchor.has(q)) rebuilt.push(...afterAnchor.get(q));
      }
      rebuilt.push(...tail);
      return dedupeQuestionsByTurnNumber(pruneQuestionsMissingFromScannedTurnWindow(rebuilt, newlyScannedQuestions));
    }

    return dedupeQuestionsByTurnNumber(pruneQuestionsMissingFromScannedTurnWindow(merged, newlyScannedQuestions));
  }

  function resetEphemeralConversationIfNeeded(scannedQuestions) {
    if (!isUnsavedConversationUrl() || scannedQuestions.length === 0) return;
    const firstHash = scannedQuestions[0].exactHash || scannedQuestions[0].hash || hashFullQuestionText(scannedQuestions[0].text);
    if (!ephemeralFirstQuestionHash) {
      ephemeralFirstQuestionHash = firstHash;
      return;
    }
    if (firstHash === ephemeralFirstQuestionHash) return;

    ephemeralConversationId = createEphemeralConversationId();
    ephemeralFirstQuestionHash = firstHash;
    currentConversationId = ephemeralConversationId;
    questions = [];
    activeQuestionId = null;
    captureCompleted = false;
    captureStatusMessage = "";
    lastRenderedQuestionSignature = "";
  }

  function applyQuestionHashOrder(items, orderedKeys) {
    if (!Array.isArray(orderedKeys) || orderedKeys.length === 0) return items;
    const order = new Map();
    orderedKeys.forEach((k, i) => { if (!order.has(k)) order.set(k, i); });
    return reindexQuestions([...items].sort((a, b) => {
      const ao = order.has(getQuestionOrderKey(a)) ? order.get(getQuestionOrderKey(a)) : Number.MAX_SAFE_INTEGER;
      const bo = order.has(getQuestionOrderKey(b)) ? order.get(getQuestionOrderKey(b)) : Number.MAX_SAFE_INTEGER;
      return ao !== bo ? ao - bo : a.index - b.index;
    }));
  }

  function applyScannedSegmentOrder(items, scannedQuestions, scanContext = {}) {
    if (!scanContext.isNearTop) return items;
    const order = new Map();
    for (const q of scannedQuestions) {
      const k = getQuestionOrderKey(q);
      if (k && !order.has(k)) order.set(k, order.size);
    }
    if (order.size === 0) return items;
    const scanned = items.filter((q) => order.has(getQuestionOrderKey(q)))
      .sort((a, b) => order.get(getQuestionOrderKey(a)) - order.get(getQuestionOrderKey(b)));
    const rest = items.filter((q) => !order.has(getQuestionOrderKey(q)));
    return reindexQuestions([...scanned, ...rest]);
  }

  // --- Scroll helpers ---
  const isPageScroller = (c) => c === window || c === document.scrollingElement || c === document.documentElement || c === document.body;
  const getScrollTop = (c) => isPageScroller(c) ? window.scrollY : c.scrollTop;
  const getScrollHeight = (c) => isPageScroller(c) ? (document.scrollingElement || document.documentElement).scrollHeight : c.scrollHeight;
  const getClientHeight = (c) => isPageScroller(c) ? window.innerHeight : c.clientHeight;
  const isAtBottom = (c) => getScrollTop(c) + getClientHeight(c) >= getScrollHeight(c) - 24;

  function scrollContainerToTop(container, top, behavior = "instant") {
    const nextTop = Math.max(0, Math.round(top));
    try {
      if (isPageScroller(container)) window.scrollTo({ top: nextTop, behavior });
      else container.scrollTo({ top: nextTop, behavior });
    } catch {
      if (isPageScroller(container)) window.scrollTo(0, nextTop);
      else container.scrollTop = nextTop;
    }
    if (!isPageScroller(container) && behavior === "instant") container.scrollTop = nextTop;
  }

  const setScrollTop = (container, top) => scrollContainerToTop(container, top, "instant");

  function isScrollableContainer(element) {
    if (!(element instanceof Element)) return false;
    return /(auto|scroll|overlay)/.test(window.getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight + 16;
  }

  function isChatScrollContainerCandidate(element) {
    if (!(element instanceof Element)) return false;
    if (!/(auto|scroll|overlay)/.test(window.getComputedStyle(element).overflowY) || element.scrollHeight <= element.clientHeight + 32) return false;
    return Boolean(element.querySelector(USER_MESSAGE_CANDIDATE_SELECTOR))
      || Array.from(element.querySelectorAll(CONVERSATION_TURN_SELECTOR)).some(isLikelyUserTurn);
  }

  function attachChatScrollListener(container) {
    if (!container || observedScrollContainer === container) return;
    if (observedScrollContainer && observedScrollContainer !== window) {
      observedScrollContainer.removeEventListener("scroll", scheduleScrollWork, true);
    }
    observedScrollContainer = container;
    if (container !== window) {
      container.addEventListener("scroll", scheduleScrollWork, { passive: true, capture: true });
    }
  }

  function findChatScrollContainer({ force = false } = {}) {
    // Priority 1: ChatGPT 2026 explicit timeline scroll container
    const explicitTimeline = document.querySelector("[data-app-action-timeline-scroll], .thread-scroll-container");
    if (explicitTimeline instanceof Element && !explicitTimeline.closest(`#${APP_ID}`) && isScrollableContainer(explicitTimeline)) {
      chatScrollContainer = explicitTimeline;
      attachChatScrollListener(explicitTimeline);
      return explicitTimeline;
    }

    const prevContainer = chatScrollContainer && !isPageScroller(chatScrollContainer) && document.documentElement.contains(chatScrollContainer)
      ? chatScrollContainer
      : null;
    if (!force && prevContainer) {
      return prevContainer;
    }
    const messages = getUserMessages();
    if (!force && chatScrollContainer && isPageScroller(chatScrollContainer) && messages.length === 0) {
      return chatScrollContainer;
    }

    const visible = messages.filter((n) => { const r = n.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; });
    for (const node of (visible.length ? visible : messages)) {
      let cur = node.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (isChatScrollContainerCandidate(cur)) {
          chatScrollContainer = cur;
          attachChatScrollListener(cur);
          return cur;
        }
        cur = cur.parentElement;
      }
    }

    const fallback = Array.from(document.querySelectorAll("main, [role='main'], section, div"))
      .filter(isChatScrollContainerCandidate)
      .sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (fallback) {
      chatScrollContainer = fallback;
      attachChatScrollListener(chatScrollContainer);
      return chatScrollContainer;
    }
    if (prevContainer && isScrollableContainer(prevContainer)) {
      chatScrollContainer = prevContainer;
      attachChatScrollListener(chatScrollContainer);
      return chatScrollContainer;
    }
    const mainRoot = document.querySelector("main, [role='main']");
    const mainScroller = mainRoot
      ? [mainRoot, ...Array.from(mainRoot.querySelectorAll("div, section"))]
        .filter((el) => !el.closest(`#${APP_ID}`) && isScrollableContainer(el))
        .sort((a, b) => b.scrollHeight - a.scrollHeight)[0]
      : null;
    chatScrollContainer = mainScroller || document.scrollingElement || document.documentElement || window;
    attachChatScrollListener(chatScrollContainer);
    return chatScrollContainer;
  }

  function getScrollableContainers(node) {
    const containers = [];
    let cur = node?.parentElement || null;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (isScrollableContainer(cur)) containers.push(cur);
      cur = cur.parentElement;
    }
    const page = document.scrollingElement || document.documentElement;
    if (page && !containers.includes(page)) containers.push(page);
    return containers;
  }

  function getElementTopInContainer(container, target) {
    if (!(target instanceof Element)) return getScrollTop(container);
    const rect = target.getBoundingClientRect();
    return isPageScroller(container)
      ? window.scrollY + rect.top
      : container.scrollTop + rect.top - container.getBoundingClientRect().top;
  }

  function getQuestionPositionAnchor(container, target) {
    const scrollHeight = getScrollHeight(container);
    const clientHeight = getClientHeight(container);
    const maxScrollTop = Math.max(1, scrollHeight - clientHeight);
    const scrollTop = getScrollTop(container);
    const targetRect = target instanceof Element ? target.getBoundingClientRect() : null;
    const containerRect = !isPageScroller(container) && container instanceof Element ? container.getBoundingClientRect() : null;
    const anchorTop = targetRect
      ? (isPageScroller(container) ? window.scrollY + targetRect.top : scrollTop + targetRect.top - (containerRect?.top || 0))
      : scrollTop;
    const offset = clampNumber(clientHeight * 0.14, 72, 120);
    const anchorTargetScrollTop = clampNumber(Math.round(anchorTop - offset), 0, maxScrollTop);

    return {
      anchorTop,
      anchorScrollTop: scrollTop,
      anchorTargetScrollTop,
      anchorScrollHeight: scrollHeight,
      anchorClientHeight: clientHeight,
      anchorRatio: clampNumber(anchorTop / maxScrollTop, 0, 1),
      anchorTargetRatio: clampNumber(anchorTargetScrollTop / maxScrollTop, 0, 1),
      anchorScrollRatio: clampNumber(scrollTop / maxScrollTop, 0, 1),
      anchorViewportOffset: targetRect ? targetRect.top - (containerRect?.top || 0) : null,
      anchorVersion: CQR_ANCHOR_VERSION
    };
  }

  function jumpElementToView(target) {
    if (!(target instanceof Element)) return;
    const offset = clampNumber(window.innerHeight * 0.14, 72, 120);
    for (const container of getScrollableContainers(target)) {
      scrollContainerToTop(container, getElementTopInContainer(container, target) - offset, "instant");
    }
  }

  function captureExitedConversationGuard(previousConvId) {
    if (!previousConvId) return;
    const reuse = exitedConversationGuard && exitedConversationGuard.fromConvId === previousConvId;
    const nodes = reuse ? exitedConversationGuard.nodes : new WeakSet();
    const strongKeys = reuse ? exitedConversationGuard.strongKeys : new Set();
    const hashes = reuse ? exitedConversationGuard.hashes : new Set();
    let count = reuse ? 1 : 0;

    for (const q of questions) {
      if (q.element instanceof Element) { nodes.add(q.element); count += 1; }
      if (isStrongElementKey(q.elementKey)) strongKeys.add(q.elementKey);
      if (q.exactHash) hashes.add(q.exactHash);
    }
    for (const node of getUserMessages()) {
      nodes.add(node);
      nodes.add(getQuestionScrollTarget(node));
      const sk = getSemanticMessageKey(node);
      if (sk) strongKeys.add(sk);
      const t = normalizeQuestionText(getMessageText(node));
      if (t) hashes.add(hashFullQuestionText(t));
      count += 1;
    }

    if (count > 0 || strongKeys.size > 0 || hashes.size > 0) {
      const now = Date.now();
      exitedConversationGuard = {
        fromConvId: previousConvId,
        nodes,
        strongKeys,
        hashes,
        createdAt: reuse ? exitedConversationGuard.createdAt : now,
        expiresAt: now + 4500
      };
    }
  }

  function isStaleExitedConversationSnapshot(scannedNodes, scannedItems) {
    const guard = exitedConversationGuard;
    if (!guard) return false;
    const now = Date.now();
    if (now > guard.expiresAt || guard.fromConvId === currentConversationId) {
      exitedConversationGuard = null;
      return false;
    }
    if (scannedNodes.length === 0) {
      // Old DOM has unmounted — guard fulfilled, ready for new chat!
      exitedConversationGuard = null;
      return false;
    }
    const allowHashFallback = now - (guard.createdAt || 0) < 1800 && scannedItems.length >= 2 && guard.hashes.size > 0;
    const allFromOldChat = scannedNodes.every((node, i) => {
      if (guard.nodes.has(node) || guard.nodes.has(getQuestionScrollTarget(node))) return true;
      const item = scannedItems[i];
      if (item && isStrongElementKey(item.elementKey) && guard.strongKeys.has(item.elementKey)) return true;
      if (allowHashFallback && item?.exactHash && guard.hashes.has(item.exactHash)) return true;
      return false;
    });
    if (!allFromOldChat) {
      exitedConversationGuard = null;
      return false;
    }
    return true;
  }

  // --- Scanning & Conversation Lifecycle ---
  function scanLoadedUserQuestions({ render = true, persist = true, silent = false } = {}) {
    const routeConvId = getConversationIdFromUrl();
    if (currentConversationId && routeConvId !== currentConversationId) {
      loadQuestionCacheForCurrentConversation();
      return questions;
    }
    if (!currentConversationId) currentConversationId = routeConvId;
    if (isHydratingQuestions) return questions;

    const container = findChatScrollContainer();
    const userNodes = getUserMessages();
    const scanned = userNodes
      .map((node, i) => {
        const text = normalizeQuestionText(getMessageText(node));
        const hash = hashQuestionText(text);
        return {
          conversationId: routeConvId,
          text,
          hash,
          exactHash: hashFullQuestionText(text),
          element: getQuestionScrollTarget(node),
          elementKey: getSemanticMessageKey(node) || `${hash}:${i}`,
          turnNumber: getConversationTurnNumber(node),
          ...getQuestionPositionAnchor(container, node)
        };
      })
      .filter((q) => q.text.length > 0 && !isIgnoredQuestionText(q.text));

    if (routeConvId !== getConversationIdFromUrl()) return questions;
    if (isStaleExitedConversationSnapshot(userNodes, scanned)) return questions;
    resetEphemeralConversationIfNeeded(scanned);

    if (activeFullScanOrder && activeFullScanOrderSet) {
      for (const q of scanned) {
        const key = getQuestionOrderKey(q);
        if (key && !activeFullScanOrderSet.has(key)) {
          activeFullScanOrderSet.add(key);
          activeFullScanOrder.push(key);
        }
      }
    }

    const sig = (list) => list.map((q) => `${q.id}:${q.loaded ? 1 : 0}:${q.elementKey || ""}:${Math.round(q.anchorTop || -1)}:${Math.round(q.anchorScrollHeight || -1)}:${q.anchorVersion || ""}`).join("|");
    const prevSig = sig(questions);
    const currentScrollTop = getScrollTop(container);
    const scanContext = {
      isNearTop: currentScrollTop <= Math.max(80, getClientHeight(container) * 0.08),
      isScrollingUp: lastChatScrollTop !== null && currentScrollTop < lastChatScrollTop - 20
    };

    questions = mergeQuestionIndex(questions, scanned, scanContext);
    questions = applyScannedSegmentOrder(questions, scanned, scanContext);
    questions = applyQuestionHashOrder(questions, activeFullScanOrder);
    lastChatScrollTop = currentScrollTop;

    const changed = prevSig !== sig(questions);
    if (persist && changed) writeQuestionCache(currentConversationId);
    if (!silent && (render || changed || isCapturingFullConversation || isRealtimeCaptureEnabled)) renderQuestionUi();
    return questions;
  }

  const scanLoadedUserQuestionsAndMerge = (options = {}) => Promise.resolve(scanLoadedUserQuestions({ render: true, persist: true, ...options }));
  const getLoadedQuestionCount = () => questions.reduce((n, q) => n + (q.loaded ? 1 : 0), 0);

  function getTimelineSortValue(q) {
    if (!hasReliableQuestionAnchor(q) && !q.loaded) return Number.MAX_SAFE_INTEGER + q.index;
    if (isFiniteNumber(q.anchorTop)) return q.anchorTop;
    if (isFiniteNumber(q.anchorTargetScrollTop)) return q.anchorTargetScrollTop;
    if (isFiniteNumber(q.anchorRatio) && isFiniteNumber(q.anchorScrollHeight) && isFiniteNumber(q.anchorClientHeight)) {
      return q.anchorRatio * Math.max(1, q.anchorScrollHeight - q.anchorClientHeight);
    }
    if (Number.isFinite(q.turnNumber)) return q.turnNumber;
    if (isFiniteNumber(q.anchorScrollRatio) && isFiniteNumber(q.anchorScrollHeight) && isFiniteNumber(q.anchorClientHeight)) {
      return q.anchorScrollRatio * Math.max(1, q.anchorScrollHeight - q.anchorClientHeight);
    }
    if (isFiniteNumber(q.anchorScrollTop)) return q.anchorScrollTop;
    return Number.MAX_SAFE_INTEGER + q.index;
  }

  function compareDirectoryQuestions(a, b) {
    if (Number.isFinite(a.turnNumber) && Number.isFinite(b.turnNumber) && a.turnNumber !== b.turnNumber) {
      return a.turnNumber - b.turnNumber;
    }
    if (isQuestionNavigable(a) && isQuestionNavigable(b)) {
      const diff = getTimelineSortValue(a) - getTimelineSortValue(b);
      if (diff !== 0) return diff;
    }
    return a.index - b.index;
  }

  function getDirectoryQuestions() {
    return questions
      .filter((question) => questionBelongsToConversation(question, currentConversationId) && !isIgnoredQuestionText(question.text))
      .slice()
      .sort(compareDirectoryQuestions);
  }

  function getQuestionStatusText(question) {
    if (question.loaded) return "";
    if (hasReliableQuestionAnchor(question)) return "已记录位置";
    if (question.source === "official-navigation") return "官方导航记录";
    return "需重新采集";
  }

  function shouldMigrateEphemeralQuestionsToPersistent(previousConvId, persistentConvId) {
    if (!persistentConvId || !previousConvId?.startsWith?.("new-chat-")) return false;
    const cachedHashes = filterQuestionsForConversation(questions, previousConvId)
      .map((q) => q.hash || hashQuestionText(q.text))
      .filter(Boolean);
    if (cachedHashes.length === 0) return false;
    const loadedHashes = new Set(getUserMessages().map((n) => hashQuestionText(getMessageText(n))).filter(Boolean));
    return loadedHashes.size > 0 && cachedHashes.some((h) => loadedHashes.has(h));
  }

  function resetConversationUiState() {
    activeLocateToken += 1;
    cancelFullConversationCapture = true;
    questions = [];
    activeQuestionId = null;
    searchQuery = "";
    exportSelectionReady = false;
    selectedMessageKeys = new Set();
    knownMessageKeys = new Set();
    exportQuestionSelectionReady = false;
    selectedQuestionKeys = new Set();
    knownQuestionExportKeys = new Set();
    lastOfficialNavigationSync = { candidateCount: 0, readableCount: 0, importedCount: 0 };
    lastRenderedQuestionSignature = "";
  }

  function hydrateQuestionsFromCacheObj(cache, conversationId) {
    questions = Array.isArray(cache?.questions)
      ? cache.questions
        .filter((q) => questionBelongsToConversation(q, conversationId, { allowUnknown: false }) && !isIgnoredQuestionText(q.text))
        .map((q, i) => hydrateCachedQuestion(q, i, conversationId))
      : [];
    captureCompleted = Boolean(cache?.captureCompleted || cache?.fullScanCompleted);
  }

  async function loadQuestionCacheForCurrentConversation() {
    const loadToken = cacheLoadToken + 1;
    cacheLoadToken = loadToken;
    window.clearTimeout(autoCollectTimer);
    const previousConvId = currentConversationId;
    const persistentConvId = getPersistentConversationIdFromUrl();
    const conversationId = getConversationIdFromUrl();

    if (persistentConvId && shouldMigrateEphemeralQuestionsToPersistent(previousConvId, persistentConvId) && questions.length > 0) {
      questions = questions.map((q) => ({
        ...q,
        conversationId: persistentConvId,
        id: String(q.id || "").startsWith(previousConvId)
          ? String(q.id).replace(previousConvId, persistentConvId)
          : `${persistentConvId}:${q.hash || hashQuestionText(q.text)}:${q.index}`
      }));
      currentConversationId = persistentConvId;
      await writeQuestionCache(persistentConvId);
      if (loadToken !== cacheLoadToken || conversationId !== getConversationIdFromUrl()) return;
    }

    if (previousConvId && previousConvId !== conversationId) {
      captureExitedConversationGuard(previousConvId);
      resetConversationUiState();
      autoCollectAttemptedConvId = "";
      conversationSwitchedAt = Date.now();
    }

    currentConversationId = conversationId;
    captureStatusMessage = "";
    isRealtimeCaptureEnabled = true;
    if (isUnsavedConversationUrl()) ephemeralFirstQuestionHash = "";
    activeQuestionId = null;
    chatScrollContainer = null;
    lastRenderedQuestionSignature = "";
    lastCaptureStatusRenderAt = 0;

    // Layer 2: Synchronous <1ms localStorage hydration (zero IPC wait!)
    const syncCache = readLocalQuestionCacheSync(conversationId);
    hydrateQuestionsFromCacheObj(syncCache, conversationId);
    renderQuestionUi();

    // Immediately scan if new DOM is already mounted (skipped safely if still previous chat's DOM)
    isHydratingQuestions = false;
    if (conversationId === getConversationIdFromUrl()) {
      scanLoadedUserQuestions({ render: true, persist: true });
      syncOfficialNavigationQuestions({ render: true, persist: true });
    }

    // Background merge from chrome.storage.local (only updates if it has more entries than localStorage)
    const asyncCache = await readQuestionCache(conversationId);
    if (loadToken !== cacheLoadToken || conversationId !== getConversationIdFromUrl()) return;
    const asyncCount = Array.isArray(asyncCache?.questions) ? asyncCache.questions.length : 0;
    if (asyncCount > questions.length) {
      hydrateQuestionsFromCacheObj(asyncCache, conversationId);
      scanLoadedUserQuestions({ render: true, persist: false });
    } else if (asyncCache?.captureCompleted || asyncCache?.fullScanCompleted) {
      captureCompleted = true;
    }

    if (conversationId === getConversationIdFromUrl()) {
      scheduleQuestionScan(questions.length === 0 ? 60 : 350);
      scheduleAutoCollectIfNeeded(conversationId);
    }
  }

  function scheduleAutoCollectIfNeeded(conversationId) {
    window.clearTimeout(autoCollectTimer);
    if (location.hostname !== "chatgpt.com") return;
    const tryAutoCollect = (attempt = 0) => {
      if (conversationId !== currentConversationId || conversationId !== getConversationIdFromUrl()) return;
      if (autoCollectAttemptedConvId === conversationId) return;
      if (captureCompleted || isCapturingFullConversation || isLocatingQuestion || isHydratingQuestions || isChatGeneratingResponse()) return;
      if (exitedConversationGuard) {
        if (attempt < 12) autoCollectTimer = window.setTimeout(() => tryAutoCollect(attempt + 1), 120);
        return;
      }
      const container = findChatScrollContainer({ force: true });
      if (getScrollHeight(container) <= getClientHeight(container) * 1.35) {
        if (attempt < 4 && questions.length === 0) autoCollectTimer = window.setTimeout(() => tryAutoCollect(attempt + 1), 180);
        return;
      }
      autoCollectAttemptedConvId = conversationId;
      captureFullConversation({ silent: true, isAuto: true });
    };
    autoCollectTimer = window.setTimeout(() => tryAutoCollect(0), 160);
  }

  const isChatGeneratingResponse = () => Boolean(document.querySelector("[data-testid='stop-button'], [aria-label*='Stop' i], [aria-label*='停止']"));
  const shouldRealtimeCapture = () => isRealtimeCaptureEnabled && !isHydratingQuestions;

  function refreshCaptureStatus(force = false) {
    if (!directory || directory.hidden) return;
    const now = Date.now();
    if (!force && now - lastCaptureStatusRenderAt < 400) return;

    const dirCount = getDirectoryQuestions().length;
    const nextMessage = isCapturingFullConversation
      ? `采集中 ${questions.length}`
      : dirCount === 0 && exitedConversationGuard
        ? "切换对话中..."
        : `${dirCount} 个问题` + (isRealtimeCaptureEnabled ? "" : " · 已暂停");

    if (!force && nextMessage === captureStatusMessage) return;
    lastCaptureStatusRenderAt = now;
    captureStatusMessage = nextMessage;
    const statusNode = directory.querySelector(".cqr-scan-bar-count");
    if (statusNode && !force) {
      statusNode.textContent = nextMessage;
      return;
    }
    renderDirectory();
  }

  function scheduleQuestionScan(delayMs = 500) {
    window.clearTimeout(mutationTimer);
    mutationTimer = window.setTimeout(() => {
      if (isCapturingFullConversation || isLocatingQuestion) return;
      if (shouldRealtimeCapture()) scanLoadedUserQuestions();
      refreshCaptureStatus();
      updateActiveDot();
    }, delayMs);
  }

  function scheduleScrollWork() {
    if (scrollTimer || isCapturingFullConversation || isLocatingQuestion) return;
    scrollTimer = window.setTimeout(() => {
      scrollTimer = null;
      if (isCapturingFullConversation || isLocatingQuestion) return;
      if (shouldRealtimeCapture()) scanLoadedUserQuestions({ render: false, persist: true });
      refreshCaptureStatus();
      updateActiveDot();
    }, isChatGeneratingResponse() ? 260 : 190);
  }

  function currentTimestampForFile() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  }

  // --- O(N) Loaded Messages & Zero-Clone Clean Text Extraction ---
  function hasAncestorInSet(node, set) {
    let cur = node;
    while (cur) {
      if (set.has(cur)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function extractCleanAssistantText(root) {
    const parts = [];
    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.nodeValue) parts.push(node.nodeValue);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.matches(".sr-only, [hidden]") || shouldSkipPdfElement(node)) return;
      for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
      if (PDF_BLOCK_TAGS.has(node.tagName)) parts.push(" ");
    }
    walk(root);
    return parts.join("").replace(/\s+/g, " ").trim();
  }

  function cloneCleanedAssistantNode(source) {
    const clone = source.cloneNode(true);
    for (const el of Array.from(clone.querySelectorAll("*")).reverse()) {
      if (el.matches(".sr-only, [hidden]") || shouldSkipPdfElement(el)) el.remove();
    }
    return clone;
  }

  function getLoadedMessages() {
    const userNodes = getUserMessages();
    const userSet = new Set(userNodes);

    const rawAssistant = Array.from(document.querySelectorAll(ASSISTANT_ROLE_SELECTOR))
      .filter((node) => !isInsideComposerOrCqr(node) && !hasAncestorInSet(node, userSet) && !shouldSkipPdfElement(node));

    // Keep innermost assistant nodes in O(A * depth) instead of O(A^2)
    const rawAssistantSet = new Set(rawAssistant);
    const hasDescendant = new Set();
    for (const node of rawAssistant) {
      let p = node.parentElement;
      while (p) {
        if (rawAssistantSet.has(p)) hasDescendant.add(p);
        p = p.parentElement;
      }
    }
    const assistantSources = rawAssistant.filter((n) => !hasDescendant.has(n));
    const assistantSet = new Set(assistantSources);

    // Role-free fallback strictly scoped to conversation turns
    for (const turn of document.querySelectorAll(CONVERSATION_TURN_SELECTOR)) {
      if (isInsideComposerOrCqr(turn)) continue;
      for (const body of turn.querySelectorAll(".markdown, .prose")) {
        if (body.closest(USER_ROLE_SELECTOR) || isInsideComposerOrCqr(body) || hasAncestorInSet(body, userSet) || shouldSkipPdfElement(body)) continue;
        if (hasAncestorInSet(body, assistantSet)) continue;
        if (assistantSources.some((src) => body.contains(src))) continue;
        assistantSources.push(body);
        assistantSet.add(body);
      }
    }

    const messageOccurrences = new Map();
    return [
      ...userNodes.map((source) => ({ role: "user", source })),
      ...assistantSources.map((source) => ({ role: "assistant", source }))
    ].sort((a, b) => a.source === b.source ? 0
      : (a.source.compareDocumentPosition(b.source) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      .map(({ role, source }, index) => {
        const text = role === "assistant" ? extractCleanAssistantText(source) : getMessageText(source);
        const turnNumber = getConversationTurnNumber(source);
        const identity = getSemanticMessageKey(source)
          || (Number.isFinite(turnNumber) ? `turn:${turnNumber}` : source.getAttribute("data-message-id") || source.id || `index:${index}`);
        const keyBase = `${role}-${identity}`;
        const occurrence = messageOccurrences.get(keyBase) || 0;
        messageOccurrences.set(keyBase, occurrence + 1);
        return {
          role,
          text,
          get node() { return role === "assistant" ? cloneCleanedAssistantNode(source) : source; },
          source,
          turnNumber,
          index,
          key: `${keyBase}-${occurrence}`
        };
      })
      .filter((m) => m.text.length > 0);
  }

  // --- Official Navigation Sync ---
  function getElementLabelValues(element, { includeTestId = false } = {}) {
    if (!(element instanceof Element)) return [];
    const attrs = ["aria-label", "title", "data-title", "data-label", "data-text", "data-question", "data-message"];
    if (includeTestId) attrs.push("data-testid", "id", "class");
    const values = attrs.map((a) => element.getAttribute(a)).filter(Boolean);
    const visibleText = getMessageText(element);
    if (visibleText && visibleText.length <= 500) values.push(visibleText);
    return Array.from(new Set(values.map(normalizeQuestionText).filter(Boolean)));
  }

  function normalizeOfficialQuestionNavigationText(label) {
    const original = normalizeQuestionText(label);
    if (!original) return "";
    let text = original
      .replace(/\b(?:current|selected|active)\b/gi, "")
      .replace(/(?:当前|已选中|选中|活动项)/g, "")
      .replace(/^\s*\d+\s*(?:\/|／)\s*\d+\s*/g, "")
      .trim();
    for (const p of OFFICIAL_PREFIX_PATTERNS) text = text.replace(p, "");
    text = text.replace(/^(?:go to|jump to|open|navigate to|scroll to|show)\s+/i, "")
      .replace(/^(?:跳转到|打开|定位到|前往|查看)\s*/, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!text || text.length > 3000) return "";
    if (/^(?:question|prompt|message|问题|提问|用户消息)\s*\d*(?:\s*(?:\/|／)\s*\d+)?$/i.test(text)) return "";
    if (/^(?:(?:conversation\s+)?(?:question\s+)?(?:navigation|navigator|map|outline)|(?:问题|对话)?(?:导航|目录|大纲)|conversation map|conversations?|messages?|questions?|目录|导出|对话|问题|更多|跳转|定位)$/i.test(text)) return "";
    if (isIgnoredQuestionText(text)) return "";
    return text;
  }

  function getOfficialQuestionNavigationEntries() {
    const fixedCache = new WeakMap();
    const hasFixedOrSticky = (el) => {
      let cur = el;
      let depth = 0;
      while (cur && cur !== document.documentElement && depth < 5) {
        let hit = fixedCache.get(cur);
        if (hit === undefined) {
          const pos = window.getComputedStyle(cur).position;
          hit = pos === "fixed" || pos === "sticky";
          fixedCache.set(cur, hit);
        }
        if (hit) return true;
        cur = cur.parentElement;
        depth += 1;
      }
      return false;
    };

    const navMarkerRe = /(?:question|prompt|user message|问题|提问|用户消息|conversation[^a-z0-9]*(?:nav|map|outline)|thread[^a-z0-9]*(?:nav|map|outline)|navigation|navigator)/i;
    const candidates = uniqueElements(Array.from(document.querySelectorAll(OFFICIAL_NAV_CANDIDATE_SELECTOR))).filter((el) => {
      if (!(el instanceof Element)) return false;
      if (el.closest(`#${APP_ID}, .cqr-directory, .cqr-export-panel, .cqr-tabs, .cqr-menu-button, .cqr-menu-trigger`) || isInsideComposerOrCqr(el) || el.closest(CONVERSATION_TURN_SELECTOR)) return false;

      let ctx = "";
      let cur = el;
      for (let d = 0; cur && cur !== document.documentElement && d < 5; d += 1, cur = cur.parentElement) {
        ctx += " " + getElementLabelValues(cur, { includeTestId: true }).join(" ");
      }
      if (!navMarkerRe.test(ctx)) return false;

      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return false;
      const inRight = rect.left >= window.innerWidth * 0.55 || rect.right >= window.innerWidth - Math.max(160, window.innerWidth * 0.16);
      return inRight || hasFixedOrSticky(el);
    });

    const entries = [];
    const hashCounts = new Map();
    const convId = currentConversationId || getConversationIdFromUrl();
    candidates.forEach((el, index) => {
      let text = "";
      for (const label of getElementLabelValues(el)) {
        text = normalizeOfficialQuestionNavigationText(label);
        if (text) break;
      }
      if (!text) return;
      const exactHash = hashFullQuestionText(text);
      hashCounts.set(exactHash, (hashCounts.get(exactHash) || 0) + 1);
      entries.push({
        conversationId: convId,
        text,
        shortText: shortQuestionText(text),
        hash: hashQuestionText(text),
        exactHash,
        element: null,
        elementKey: `official-nav:${index}:${exactHash}`,
        loaded: false,
        source: "official-navigation",
        officialNavIndex: entries.length + 1
      });
    });

    lastOfficialNavigationSync = { ...lastOfficialNavigationSync, candidateCount: candidates.length, readableCount: entries.length };
    return entries;
  }

  function mergeOfficialNavigationQuestions(entries) {
    if (!entries.length) return { changed: false, importedCount: 0 };
    const now = Date.now();
    const items = questions
      .filter((q) => questionBelongsToConversation(q, currentConversationId, { allowUnknown: false }) && !isIgnoredQuestionText(q.text))
      .map((q, i) => ({ ...q, index: i + 1 }));
    const sig = (list) => list.map((q) => `${q.id}:${q.index}:${q.text}:${q.elementKey || ""}:${q.source || ""}:${q.officialNavIndex || ""}`).join("|");
    const beforeSig = sig(items);

    const used = new Set();
    const byKey = new Map();
    const byExact = new Map();
    for (const q of items) {
      if (q.elementKey && !byKey.has(q.elementKey)) byKey.set(q.elementKey, q);
      const eh = q.exactHash || hashFullQuestionText(q.text);
      let list = byExact.get(eh);
      if (!list) { list = []; byExact.set(eh, list); }
      list.push(q);
    }

    let importedCount = 0;
    let lastPlaced = -1;

    entries.forEach((entry, entryIndex) => {
      let existing = byKey.get(entry.elementKey);
      if (existing && used.has(existing)) existing = null;
      if (!existing) {
        const list = byExact.get(entry.exactHash);
        if (list) existing = list.find((q) => !used.has(q)) || null;
      }
      if (!existing) {
        existing = findQuestionByStableIdentity(items.filter((q) => !used.has(q)), entry);
      }

      if (existing) {
        used.add(existing);
        existing.conversationId = currentConversationId;
        existing.text = entry.text;
        existing.shortText = shortQuestionText(entry.text);
        existing.hash = entry.hash;
        existing.exactHash = entry.exactHash;
        existing.source = existing.source || entry.source;
        existing.officialNavIndex = entryIndex + 1;
        existing.lastSeenAt = now;

        const curIdx = items.indexOf(existing);
        if (lastPlaced >= 0 && curIdx >= 0 && curIdx < lastPlaced) {
          items.splice(curIdx, 1);
          lastPlaced -= 1;
          items.splice(lastPlaced + 1, 0, existing);
          lastPlaced += 1;
        } else {
          lastPlaced = curIdx;
        }
        return;
      }

      const next = {
        id: `${currentConversationId}:${entry.hash}:official-${entryIndex + 1}`,
        conversationId: currentConversationId,
        index: 0,
        text: entry.text,
        shortText: shortQuestionText(entry.text),
        hash: entry.hash,
        exactHash: entry.exactHash,
        element: null,
        elementKey: entry.elementKey,
        turnNumber: null,
        ...pickAnchorFields(null),
        firstSeenAt: now,
        lastSeenAt: now,
        loaded: false,
        source: entry.source,
        officialNavIndex: entryIndex + 1
      };
      const insertIdx = lastPlaced >= 0 ? lastPlaced + 1 : 0;
      items.splice(insertIdx, 0, next);
      lastPlaced = insertIdx;
      importedCount += 1;
    });

    questions = dedupeQuestionsByTurnNumber(reindexQuestions(items));
    return { changed: beforeSig !== sig(questions), importedCount };
  }

  function syncOfficialNavigationQuestions({ render = false, persist = true } = {}) {
    const routeConvId = getConversationIdFromUrl();
    if (currentConversationId && routeConvId !== currentConversationId) return { changed: false, importedCount: 0 };
    if (!currentConversationId) currentConversationId = routeConvId;

    const entries = getOfficialQuestionNavigationEntries();
    if (entries.length === 0) {
      lastOfficialNavigationSync = { ...lastOfficialNavigationSync, importedCount: 0 };
      return { changed: false, importedCount: 0 };
    }
    const result = mergeOfficialNavigationQuestions(entries);
    lastOfficialNavigationSync = { ...lastOfficialNavigationSync, importedCount: result.importedCount };
    if (result.changed && persist) writeQuestionCache(currentConversationId);
    if (result.changed && render) renderQuestionUi();
    return result;
  }

  function getExportQuestions() {
    syncOfficialNavigationQuestions({ render: false, persist: true });
    return getDirectoryQuestions();
  }

  function getQuestionExportKey(question) {
    const stableKey = getSerializedQuestionKey(question) || getQuestionOrderKey(question);
    if (stableKey) return `question:${stableKey}`;
    const text = normalizeQuestionText(question?.text);
    return `question:${question?.index || 0}:${question?.exactHash || hashFullQuestionText(text)}`;
  }

  function syncSelectionKeys(nextKeys, state) {
    if (!state.ready) {
      state.selected = new Set(nextKeys);
      state.ready = true;
    } else {
      for (const key of nextKeys) {
        if (!state.known.has(key)) state.selected.add(key);
      }
      state.selected = new Set(Array.from(state.selected).filter((k) => nextKeys.has(k)));
    }
    state.known = nextKeys;
    return state;
  }

  function syncQuestionExportSelection(exportQuestions) {
    const next = syncSelectionKeys(new Set(exportQuestions.map(getQuestionExportKey)), {
      ready: exportQuestionSelectionReady,
      selected: selectedQuestionKeys,
      known: knownQuestionExportKeys
    });
    exportQuestionSelectionReady = next.ready;
    selectedQuestionKeys = next.selected;
    knownQuestionExportKeys = next.known;
  }

  function syncExportSelection(messages) {
    const next = syncSelectionKeys(new Set(messages.map((m) => m.key)), {
      ready: exportSelectionReady,
      selected: selectedMessageKeys,
      known: knownMessageKeys
    });
    exportSelectionReady = next.ready;
    selectedMessageKeys = next.selected;
    knownMessageKeys = next.known;
  }

  function getSelectedExportQuestions() {
    const list = getExportQuestions();
    syncQuestionExportSelection(list);
    return list.filter((q) => selectedQuestionKeys.has(getQuestionExportKey(q)));
  }

  function getSelectedMessages() {
    const list = getLoadedMessages();
    syncExportSelection(list);
    return list.filter((m) => selectedMessageKeys.has(m.key));
  }

  // --- Answer Overview (Memoized) & O(1) Indexed Pairing ---
  function trimTextToLength(text, maxLength) {
    const n = String(text || "").replace(/\s+/g, " ").trim();
    return n.length <= maxLength ? n : `${n.slice(0, Math.max(0, maxLength - 3)).trimEnd()}...`;
  }

  const OVERVIEW_CODE_RE = /```[\s\S]*?```/g;
  const OVERVIEW_MD_RE = /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)、]\s+)/gm;
  const OVERVIEW_ACK_RE = /^(?:你说得对|没错|是的|当然|好的|明白了|收到|看了你发的截图|看了截图|从截图来看)[，,。.!！\s]*/i;
  const OVERVIEW_LEAD_RE = /^(?:首先|其次|再次|最后|总之|综上|因此|所以|也就是说|换句话说|具体来说|简单来说|简而言之|核心是|结论是|最终结论是|可以确定的是|这意味着)[，,:：\s]*/i;
  const OVERVIEW_TRAIL_RE = /[。！？!?；;.\s]+$/g;
  const OVERVIEW_SENT_RE = /[^。！？!?；;.]+[。！？!?；;.]?/g;
  const OVERVIEW_CONCL_RE = /(?:结论|总结|总之|综上|因此|所以|最终|核心|本质|关键|可以确定|意味着)/;
  const OVERVIEW_CAUSE_RE = /(?:原因|问题在于|由于|因为|导致|说明|表明|区别|取决于)/;
  const OVERVIEW_ACTION_RE = /(?:建议|应该|需要|可以通过|解决|修复|做法|方案)/;
  const OVERVIEW_CONTRAST_RE = /(?:但是|不过|而不是|并非|实际上|同时|另外)/;
  const OVERVIEW_TECH_RE = /[0-9%]|(?:API|DOM|CSS|JavaScript|ChatGPT|GPT|Codex|Plus)/i;
  const OVERVIEW_FILLER_RE = /^(?:希望这能帮到你|如果你愿意|如果需要|需要的话|你可以继续|欢迎继续|还有问题|我可以继续|我再帮你|下面我来|接下来我会)/i;

  function cleanAssistantReplyForOverview(text) {
    let s = String(text || "");
    if (s.includes("```")) {
      s = s.replace(OVERVIEW_CODE_RE, (block) => {
        const lines = block.replace(/```[a-z0-9_-]*\s*/i, "").replace(/```$/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        return lines.length > 0 ? `代码：${lines.slice(0, 2).join(" ")}` : "";
      });
    }
    return s.replace(OVERVIEW_MD_RE, "").replace(OVERVIEW_ACK_RE, "").replace(/\s+/g, " ").trim();
  }

  function stripOverviewSentence(sentence) {
    return String(sentence || "").replace(OVERVIEW_ACK_RE, "").replace(OVERVIEW_LEAD_RE, "").replace(OVERVIEW_TRAIL_RE, "").trim();
  }

  function scoreOverviewSentence(sentence, index, total) {
    const normalized = stripOverviewSentence(sentence);
    let score = 0;
    if (normalized.length >= 18 && normalized.length <= 110) score += 4;
    if (normalized.length > 160) score -= 3;
    if (index >= Math.max(1, total - Math.ceil(total * 0.35))) score += 3;
    if (index > 0 && index < total - 1) score += 1;
    if (OVERVIEW_CONCL_RE.test(sentence)) score += 7;
    if (OVERVIEW_CAUSE_RE.test(sentence)) score += 4;
    if (OVERVIEW_ACTION_RE.test(sentence)) score += 4;
    if (OVERVIEW_CONTRAST_RE.test(sentence)) score += 2;
    if (OVERVIEW_TECH_RE.test(sentence)) score += 1;
    if (!normalized || normalized.length < 8 || OVERVIEW_FILLER_RE.test(normalized)) score -= 12;
    return score;
  }

  function chooseOverviewSentence(sentences, startIndex = 0, endIndex = sentences.length) {
    let best = null;
    for (let i = startIndex; i < endIndex; i += 1) {
      const score = scoreOverviewSentence(sentences[i], i, sentences.length);
      if (!best || score > best.score) best = { sentence: sentences[i], index: i, score };
    }
    return best;
  }

  function buildAssistantReplyOverview(text) {
    const key = String(text || "");
    if (!key) return "";
    const cached = overviewCache.get(key);
    if (cached !== undefined) return cached;

    const cleaned = cleanAssistantReplyForOverview(key);
    let result = "";
    if (cleaned) {
      const sentences = (cleaned.match(/[^。！？!?；;.]+[。！？!?；;.]?/g) || [cleaned])
        .map((s) => s.trim())
        .filter((s) => s.length >= 6);
      if (sentences.length === 0) {
        result = trimTextToLength(cleaned, 190);
      } else if (sentences.length === 1) {
        result = trimTextToLength(stripOverviewSentence(sentences[0]), 190);
      } else {
        const splitIdx = Math.max(1, Math.ceil(sentences.length * 0.45));
        const openingText = stripOverviewSentence(chooseOverviewSentence(sentences, 0, splitIdx)?.sentence);
        const conclusionText = stripOverviewSentence((chooseOverviewSentence(sentences, splitIdx, sentences.length) || chooseOverviewSentence(sentences))?.sentence);
        if (!openingText) result = trimTextToLength(conclusionText || cleaned, 190);
        else if (!conclusionText || textsLikelyMatch(openingText, conclusionText)) result = trimTextToLength(openingText, 190);
        else result = trimTextToLength(`回答先说明${openingText}，并最终指出${conclusionText}。`, 210);
      }
    }

    if (overviewCache.size >= OVERVIEW_CACHE_LIMIT) overviewCache.delete(overviewCache.keys().next().value);
    overviewCache.set(key, result);
    return result;
  }

  function getQuestionAnswerPairs() {
    const pairs = [];
    let currentPair = null;
    const commitPair = () => {
      if (!currentPair) return;
      const answerText = currentPair.assistantMessages.map((m) => m.text).filter(Boolean).join("\n\n");
      pairs.push({
        ...currentPair,
        questionHash: hashQuestionText(currentPair.userMessage.text),
        questionExactHash: hashFullQuestionText(currentPair.userMessage.text),
        answerText,
        answerOverview: buildAssistantReplyOverview(answerText)
      });
    };

    for (const message of getLoadedMessages()) {
      if (message.role === "user") {
        commitPair();
        currentPair = { userMessage: message, assistantMessages: [] };
      } else if (message.role === "assistant" && currentPair) {
        currentPair.assistantMessages.push(message);
      }
    }
    commitPair();
    return pairs;
  }

  function buildAnswerPairIndex(pairs) {
    const byTurn = new Map();
    const byExactHash = new Map();
    const byHash = new Map();
    for (const pair of pairs) {
      const msg = pair.userMessage;
      if (Number.isFinite(msg?.turnNumber) && !byTurn.has(msg.turnNumber)) byTurn.set(msg.turnNumber, pair);
      const eh = pair.questionExactHash || hashFullQuestionText(msg?.text);
      let elist = byExactHash.get(eh);
      if (!elist) { elist = []; byExactHash.set(eh, elist); }
      elist.push(pair);
      const h = pair.questionHash || hashQuestionText(msg?.text);
      let hlist = byHash.get(h);
      if (!hlist) { hlist = []; byHash.set(h, hlist); }
      hlist.push(pair);
    }
    return { __isPairIndex: true, pairs, byTurn, byExactHash, byHash };
  }

  function questionMatchesMessage(question, message) {
    if (!question || !message) return false;
    if (Number.isFinite(question.turnNumber) && Number.isFinite(message.turnNumber)) {
      return question.turnNumber === message.turnNumber;
    }
    const qt = normalizeQuestionText(question.text);
    const mt = normalizeQuestionText(message.text);
    if (!qt || !mt) return false;
    if (qt === mt) return true;
    const qExact = question.exactHash || hashFullQuestionText(qt);
    if (qExact && qExact === hashFullQuestionText(mt)) return true;
    const qHash = question.hash || hashQuestionText(qt);
    return Boolean(qHash && qHash === hashQuestionText(mt) && textsLikelyMatch(qt, mt));
  }

  function findAnswerPairForQuestion(question, pairsOrIndex) {
    const isIdx = Boolean(pairsOrIndex?.__isPairIndex);
    const pairs = isIdx ? pairsOrIndex.pairs : (pairsOrIndex || []);

    if (Number.isFinite(question?.turnNumber)) {
      const byTurn = isIdx
        ? pairsOrIndex.byTurn.get(question.turnNumber)
        : pairs.find((pair) => pair.userMessage.turnNumber === question.turnNumber);
      if (byTurn) return byTurn;
    }
    if (question?.element instanceof Element) {
      const byElement = pairs.filter((pair) => pair.userMessage.source instanceof Element && question.element.contains(pair.userMessage.source));
      if (byElement.length === 1) return byElement[0];
    }
    if (isIdx) {
      const qExact = question?.exactHash || hashFullQuestionText(question?.text);
      const exactList = pairsOrIndex.byExactHash.get(qExact);
      if (exactList) {
        const filtered = exactList.filter((pair) => questionMatchesMessage(question, pair.userMessage));
        if (filtered.length === 1) return filtered[0];
        if (filtered.length > 1) return null;
      }
      const qHash = question?.hash || hashQuestionText(question?.text);
      const hashList = pairsOrIndex.byHash.get(qHash);
      if (!hashList) return null;
      const matches = hashList.filter((pair) => questionMatchesMessage(question, pair.userMessage));
      return matches.length === 1 ? matches[0] : null;
    }
    const matches = pairs.filter((pair) => questionMatchesMessage(question, pair.userMessage));
    return matches.length === 1 ? matches[0] : null;
  }

  function formatAnswerOverviewStatus(question, pair) {
    if (pair?.answerOverview) return pair.answerOverview;
    if (pair && pair.assistantMessages.length === 0) return "GPT 回复暂未生成或仍在加载。";
    if (!question.loaded) return "一句话概览需先加载到当前页面。";
    return "当前未识别到这个问题下面的 GPT 回复。";
  }

  function getAnswerOverviewForQuestion(question, pairsOrIndex) {
    return formatAnswerOverviewStatus(question, findAnswerPairForQuestion(question, pairsOrIndex));
  }

  // --- Markdown, PDF, and PNG Export ---
  const roleHeading = (role) => role === "user" ? "User" : role === "assistant" ? "Assistant" : role === "question" ? "Question" : role.charAt(0).toUpperCase() + role.slice(1);
  const selectedQuestionStatusLine = (q) => { const s = getQuestionStatusText(q); return s ? `状态：${s}` : ""; };

  function buildQuestionMarkdownExport(exportQuestions = getSelectedExportQuestions()) {
    const sections = exportQuestions.map((q, i) => {
      const s = getQuestionStatusText(q);
      return `## Question ${i + 1}${s ? `\n\n> 状态：${s}` : ""}\n\n${q.text}`;
    });
    return ["# ChatGPT Questions Export", "", `Exported at: ${new Date().toLocaleString()}`, `Source: ${location.href}`, `Questions: ${exportQuestions.length}`, "", sections.join("\n\n---\n\n")].join("\n");
  }

  function buildConversationMarkdownExport(messages = getSelectedMessages()) {
    const counters = {};
    const sections = messages.map((m) => {
      const h = roleHeading(m.role);
      counters[h] = (counters[h] || 0) + 1;
      return `## ${h} ${counters[h]}\n\n${m.text}`;
    });
    return ["# ChatGPT Conversation Export", "", `Exported at: ${new Date().toLocaleString()}`, `Source: ${location.href}`, "", sections.join("\n\n---\n\n")].join("\n");
  }

  function buildMarkdownExport() {
    return exportMode === "questions" ? buildQuestionMarkdownExport() : buildConversationMarkdownExport();
  }

  function extractRichMessageContent(messageElement) {
    const segments = [];
    const visitedFormulas = new Set();
    const appendText = (content) => {
      if (!content) return;
      const prev = segments[segments.length - 1];
      if (prev?.type === "text") prev.content += content;
      else segments.push({ type: "text", content });
    };
    const appendNl = () => {
      const prev = segments[segments.length - 1];
      if (!prev || prev.type !== "text" || !/\n\s*$/.test(prev.content)) appendText("\n");
    };

    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) { appendText(node.nodeValue || ""); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.closest(`#${APP_ID}`) || shouldSkipPdfElement(node)) return;

      const formulaEl = window.CQRFormulaExtract?.findFormulaElement?.(node);
      if (formulaEl === node && !visitedFormulas.has(formulaEl)) {
        visitedFormulas.add(formulaEl);
        const f = window.CQRFormulaExtract.extractFormulaData(formulaEl);
        if (f?.latex) segments.push({ type: "formula", latex: f.latex, mathml: f.mathml, display: f.isDisplay, isFallback: f.isFallback });
        return;
      }
      if (node.matches("pre")) {
        const code = node.querySelector("code") || node;
        const langMatch = String(code.className || "").match(/language-([^\s]+)/);
        segments.push({ type: "code", content: code.innerText || code.textContent || "", language: langMatch ? langMatch[1] : "" });
        return;
      }
      if (node.matches("br")) { appendNl(); return; }

      const isBlock = PDF_BLOCK_TAGS.has(node.tagName);
      if (isBlock && segments.length > 0) appendNl();
      for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
      if (isBlock) appendNl();
    }

    walk(messageElement);
    return segments
      .map((s) => s.type !== "text" ? s : { ...s, content: s.content.replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n") })
      .filter((s) => s.type !== "text" || s.content.trim().length > 0);
  }

  function getSelectedRichMessages() {
    return getSelectedMessages()
      .map((m) => ({ role: m.role, index: m.index, segments: extractRichMessageContent(m.node) }))
      .filter((m) => m.segments.length > 0);
  }

  function getSelectedRichQuestions() {
    return getSelectedExportQuestions()
      .map((q, index) => ({ role: "question", index, meta: selectedQuestionStatusLine(q), segments: [{ type: "text", content: q.text }] }))
      .filter((m) => String(m.segments[0].content || "").trim());
  }

  function renderFormulaToHtml(segment) {
    const latex = window.CQRFormulaClipboard?.stripMathDelimiters?.(segment.latex) || String(segment.latex || "").trim();
    const fallback = `<span class="formula-fallback">${escapeHtml(latex)}</span>`;
    if (!segment.isFallback && segment.mathml) {
      const sanitized = window.CQRFormulaClipboard?.sanitizeMathML
        ? window.CQRFormulaClipboard.sanitizeMathML(segment.mathml)
        : fallback;
      return sanitized || fallback;
    }
    return fallback;
  }

  function generatePrintHtml(messages, sourceUrl, options = {}) {
    const exportedAt = new Date().toLocaleString();
    const title = options.title || "ChatGPT Conversation Export";
    const countLabel = options.countLabel || "Messages";
    const counters = {};
    const messageHtml = messages.map((m) => {
      const h = roleHeading(m.role);
      counters[h] = (counters[h] || 0) + 1;
      const meta = m.meta ? `<div class="message-meta">${escapeHtml(m.meta)}</div>` : "";
      const body = m.segments.map((s) => {
        if (s.type === "code") {
          const lang = s.language ? `<div class="code-language">${escapeHtml(s.language)}</div>` : "";
          return `<pre>${lang}<code>${escapeHtml(s.content)}</code></pre>`;
        }
        if (s.type === "formula") {
          const fh = renderFormulaToHtml(s);
          return s.display ? `<div class="formula formula-display">${fh}</div>` : `<span class="formula formula-inline">${fh}</span>`;
        }
        return `<span class="content-text">${escapeHtml(s.content)}</span>`;
      }).join("");
      return `<section class="message"><div class="role">${escapeHtml(`${h} ${counters[h]}`)}</div>${meta}<div class="content">${body}</div></section>`;
    }).join("");

    return `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title><style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;background:#f6f7f9;color:#111827;margin:0;padding:32px}
.page{max-width:820px;margin:0 auto;background:#fff;padding:40px;border-radius:16px;box-shadow:0 12px 32px rgba(15,23,42,.08)}
.toolbar{display:flex;justify-content:flex-end;margin-bottom:24px}
.print-button{padding:10px 16px;border:1px solid #d0d7de;border-radius:10px;background:#fff;color:#111827;cursor:pointer;font-size:14px}
h1{margin:0 0 12px;font-size:28px;line-height:1.25}
.meta{color:#64748b;font-size:13px;line-height:1.7;margin-bottom:18px;word-break:break-all}
.message{border-top:1px solid #e5e7eb;padding:14px 0;break-inside:auto;page-break-inside:auto}
.role{color:#334155;font-size:15px;font-weight:700;margin-bottom:8px}
.message-meta{margin:-2px 0 8px;color:#64748b;font-size:12px;line-height:1.5}
.content,.content-text{white-space:pre-wrap;word-break:break-word;font-size:15px;line-height:1.65}
.formula{color:#111827}.formula-inline{display:inline;white-space:normal}.formula-display{display:block;margin:10px 0;overflow-x:auto;text-align:center;white-space:normal}
.formula math{font-size:1.08em;max-width:100%}.formula-inline math{display:inline math;vertical-align:middle}.formula-display math{display:block math;margin:0 auto}
.formula-fallback{border-radius:6px;background:#f8fafc;padding:0 4px;color:#334155;font-family:Consolas,Menlo,monospace;white-space:pre-wrap}
pre,code{font-family:Consolas,Menlo,monospace}
pre{background:#f3f4f6;padding:12px;border-radius:10px;overflow-x:auto;white-space:pre-wrap;word-break:break-word}
.code-language{margin:0 0 8px;color:#64748b;font-size:12px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
@page{size:A4;margin:14mm}
@media print{body{background:#fff;padding:0}.page{max-width:none;box-shadow:none;border-radius:0;padding:0}.toolbar{display:none}.formula-display{overflow:visible}}
</style></head><body><div class="page"><div class="toolbar"><button id="cqr-print-button" class="print-button" type="button">打印 / 保存为 PDF</button></div><h1>${escapeHtml(title)}</h1><div class="meta"><div>Exported at: ${escapeHtml(exportedAt)}</div><div>Source: ${escapeHtml(sourceUrl)}</div><div>${escapeHtml(countLabel)}: ${messages.length}</div></div>${messageHtml}</div><script>window.focus();<\/script></body></html>`;
  }

  function openPdfPreview(messages, options = {}) {
    const preview = window.open("", "_blank");
    if (!preview) { showToast("无法打开 PDF 预览页", true); return; }
    preview.document.open();
    preview.document.write(generatePrintHtml(messages, location.href, options));
    preview.document.close();
    preview.focus();
    window.setTimeout(() => {
      const printPreview = () => { preview.focus(); window.setTimeout(() => preview.print(), 50); };
      preview.document.getElementById("cqr-print-button")?.addEventListener("click", printPreview);
      printPreview();
    }, 100);
  }

  function handleExportPdf() {
    if (exportMode === "questions") {
      const list = getSelectedRichQuestions();
      if (!list.length) { showToast("请先选择要导出的问题", true); return; }
      openPdfPreview(list, { title: "ChatGPT Questions Export", countLabel: "Questions" });
      return;
    }
    const messages = getSelectedRichMessages();
    if (!messages.length) { showToast("请至少选择一条消息", true); return; }
    openPdfPreview(messages);
  }

  function buildImageExportDocument(titleText, metaText, nodes, gapPx) {
    const width = clampNumber(window.innerWidth - 32, 320, 1080);
    const stage = createEl("div", "cqr-image-export-stage", null, { style: "position:fixed;z-index:2147483647;inset:0;overflow:hidden;background:#ffffff;pointer-events:none;" });
    const root = createEl("div", "cqr-image-export-root", null, { style: `position:absolute;left:50%;top:0;width:${width}px;box-sizing:border-box;padding:42px 52px;background:#ffffff;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;line-height:1.5;transform:translateX(-50%);` });
    const list = createEl("div", null, null, { style: `display:grid;gap:${gapPx}px;width:100%;` });
    list.append(...nodes);
    root.append(
      createEl("div", null, titleText, { style: "margin:0 0 8px;font-size:26px;font-weight:700;line-height:1.25;color:#111827;" }),
      createEl("div", null, metaText, { style: "margin:0 0 30px;font-size:14px;line-height:1.7;color:#64748b;" }),
      list
    );
    stage.append(root);
    document.documentElement.append(stage);
    return { stage, root, width };
  }

  function cloneMessageForImageExport(message) {
    const clone = message.node.cloneNode(true);
    for (const el of Array.from(clone.querySelectorAll("*"))) {
      if (el.closest(`#${APP_ID}`) || el.matches("script, style, link, textarea, input, select, button, [role='button']")
        || el.matches(SKIP_IMAGE_SELECTOR) || el.closest(SKIP_IMAGE_SELECTOR)) { el.remove(); continue; }
      const raw = el.textContent || "";
      if (raw.length <= 80 && /^(?:(?:已)?思考(?:中|完成)?.*(?:展开|收起)?|展开|收起)$/.test(raw.replace(/\s+/g, ""))) el.remove();
    }
    clone.removeAttribute("id");
    clone.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    clone.style.cssText += ";animation:none;transition:none;max-width:none;width:100%;";
    const wrapper = createEl("section", "cqr-image-message", null, { "data-role": message.role, style: "display:block;width:100%;margin:0;padding:0;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;" });
    const content = createEl("div", "cqr-image-message-content", null, { style: "display:block;width:100%;margin:0;padding:0;" });
    content.append(clone);
    wrapper.append(content);
    return wrapper;
  }

  function createQuestionForImageExport(question, index) {
    const wrapper = createEl("section", "cqr-image-message", null, { "data-role": "question", style: "display:block;width:100%;margin:0;padding:0;color:#111827;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif;" });
    wrapper.append(createEl("div", null, `Question ${index + 1}`, { style: "margin:0 0 8px;color:#334155;font-size:15px;font-weight:700;line-height:1.4;" }));
    const status = selectedQuestionStatusLine(question);
    if (status) wrapper.append(createEl("div", null, status, { style: "margin:-2px 0 8px;color:#64748b;font-size:12px;line-height:1.5;" }));
    wrapper.append(createEl("div", "cqr-image-message-content", question.text, { style: "display:block;width:100%;margin:0;padding:0;white-space:pre-wrap;word-break:break-word;font-size:15px;line-height:1.65;" }));
    return wrapper;
  }

  async function captureVisibleTabPng() {
    let lastError = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        return await new Promise((resolve, reject) => {
          chrome.runtime.sendMessage({ type: "capture-visible-tab" }, (res) => {
            if (chrome.runtime.lastError || !res?.ok || !res.url) {
              reject(new Error(chrome.runtime.lastError?.message || res?.error || "Failed to capture tab"));
            } else resolve(res.url);
          });
        });
      } catch (err) {
        lastError = err;
        if (!/capture|quota|rate|activeTab|permission|invoked|visible/i.test(err?.message || "")) break;
        await delay(900 + attempt * 400);
      }
    }
    throw lastError || new Error("Failed to capture tab");
  }

  async function renderImageExportDocumentToPngBlob(exportDocument) {
    try {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const width = Math.ceil(exportDocument.width);
      const height = Math.ceil(exportDocument.root.scrollHeight);
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const viewportHeight = window.innerHeight;
      const rootLeft = Math.round((window.innerWidth - width) / 2);
      if (height * scale > 30000) throw new Error("Image export is too tall");

      const canvas = document.createElement("canvas");
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);

      for (let offset = 0; offset < height; offset += viewportHeight) {
        const segH = Math.min(viewportHeight, height - offset);
        exportDocument.root.style.transform = `translateX(-50%) translateY(-${offset}px)`;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const captureUrl = await captureVisibleTabPng();
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = captureUrl;
        });
        const imgScale = img.width / window.innerWidth;
        ctx.drawImage(img, rootLeft * imgScale, 0, width * imgScale, segH * imgScale, 0, offset, width, segH);
        if (offset + viewportHeight < height) await delay(650);
      }

      return await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Failed to encode PNG")), "image/png");
      });
    } finally {
      exportDocument.stage.remove();
    }
  }

  function renderMessagesToPngBlob(messages) {
    return renderImageExportDocumentToPngBlob(buildImageExportDocument(
      "ChatGPT Conversation Export",
      `导出时间：${new Date().toLocaleString()} · 已选消息：${messages.length}`,
      messages.map(cloneMessageForImageExport),
      26
    ));
  }

  function renderQuestionsToPngBlob(questionsForImage) {
    return renderImageExportDocumentToPngBlob(buildImageExportDocument(
      "ChatGPT Questions Export",
      `导出时间：${new Date().toLocaleString()} · 已选问题：${questionsForImage.length}`,
      questionsForImage.map(createQuestionForImageExport),
      22
    ));
  }

  async function handleExportImage() {
    const isQ = exportMode === "questions";
    const items = isQ ? getSelectedExportQuestions() : getSelectedMessages();
    if (!items.length) {
      showToast(isQ ? "请先选择要导出的问题" : "请先选择要导出的对话", true);
      return;
    }
    try {
      showToast("正在导出图片...");
      const blob = isQ ? await renderQuestionsToPngBlob(items) : await renderMessagesToPngBlob(items);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${isQ ? "chatgpt-questions" : "chatgpt-conversation"}-${currentTimestampForFile()}.png`;
      link.style.display = "none";
      document.documentElement.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      showToast("已导出图片");
    } catch (err) {
      const msg = err?.message === "Image export is too tall"
        ? (isQ ? "图片过长，请少选几个问题后再导出" : "图片过长，请少选几条消息后再导出")
        : `导出图片失败：${err?.message || "请稍后重试"}`;
      showToast(msg, true);
    }
  }

  async function copyMarkdown() {
    const count = exportMode === "questions" ? getSelectedExportQuestions().length : getSelectedMessages().length;
    if (!count) { showToast(exportMode === "questions" ? "请先选择要导出的问题" : "请先选择要导出的对话", true); return; }
    try {
      await navigator.clipboard.writeText(buildMarkdownExport());
      showToast("已复制 Markdown");
    } catch {
      showToast("复制 Markdown 失败", true);
    }
  }

  function downloadMarkdown() {
    const count = exportMode === "questions" ? getSelectedExportQuestions().length : getSelectedMessages().length;
    if (!count) { showToast(exportMode === "questions" ? "请先选择要导出的问题" : "请先选择要导出的对话", true); return; }
    const filename = `${exportMode === "questions" ? "chatgpt-questions" : "chatgpt-conversation"}-${currentTimestampForFile()}.md`;
    chrome.runtime.sendMessage({ type: "download-markdown", filename, markdown: buildMarkdownExport() }, (res) => {
      showToast(chrome.runtime.lastError || !res?.ok ? "导出 Markdown 失败" : "已导出 Markdown", Boolean(chrome.runtime.lastError || !res?.ok));
    });
  }

  // --- Directory Resize & Core UI Shell ---
  function startDirectoryResize(event, direction) {
    if (!directory) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = directory.getBoundingClientRect();
    directoryResizeState = { direction, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top, width: rect.width, height: rect.height };
    Object.assign(directory.style, { left: `${Math.round(rect.left)}px`, top: `${Math.round(rect.top)}px`, right: "auto", width: `${Math.round(rect.width)}px`, height: `${Math.round(rect.height)}px`, transform: "none" });
    directory.classList.add("is-resizing");
    event.currentTarget.setPointerCapture?.(event.pointerId);
    window.addEventListener("pointermove", handleDirectoryResizeMove, true);
    window.addEventListener("pointerup", stopDirectoryResize, true);
    window.addEventListener("pointercancel", stopDirectoryResize, true);
  }

  function handleDirectoryResizeMove(event) {
    if (!directoryResizeState || !directory) return;
    event.preventDefault();
    const s = directoryResizeState;
    const dx = event.clientX - s.startX;
    const dy = event.clientY - s.startY;
    const maxW = Math.max(320, window.innerWidth - 24);
    const maxH = Math.max(280, window.innerHeight - 24);
    let w = clampNumber(s.direction.includes("e") ? s.width + dx : s.direction.includes("w") ? s.width - dx : s.width, 320, maxW);
    let h = clampNumber(s.direction.includes("s") ? s.height + dy : s.direction.includes("n") ? s.height - dy : s.height, 280, maxH);
    let l = clampNumber(s.direction.includes("w") ? s.left + s.width - w : s.left, 12, window.innerWidth - w - 12);
    let t = clampNumber(s.direction.includes("n") ? s.top + s.height - h : s.top, 12, window.innerHeight - h - 12);
    Object.assign(directory.style, { left: `${Math.round(l)}px`, top: `${Math.round(t)}px`, width: `${Math.round(w)}px`, height: `${Math.round(h)}px` });
  }

  function stopDirectoryResize(event) {
    if (!directoryResizeState) return;
    if (event?.pointerId === directoryResizeState.pointerId) event.target?.releasePointerCapture?.(event.pointerId);
    directoryResizeState = null;
    directory?.classList.remove("is-resizing");
    window.removeEventListener("pointermove", handleDirectoryResizeMove, true);
    window.removeEventListener("pointerup", stopDirectoryResize, true);
    window.removeEventListener("pointercancel", stopDirectoryResize, true);
  }

  function ensureDirectoryResizeHandles() {
    if (!directory) return;
    for (const dir of ["n", "e", "s", "w", "ne", "se", "sw", "nw"]) {
      if (directory.querySelector(`.cqr-resize-handle[data-direction="${dir}"]`)) continue;
      const handle = document.createElement("div");
      handle.className = `cqr-resize-handle is-${dir}`;
      handle.dataset.direction = dir;
      handle.setAttribute("aria-hidden", "true");
      handle.addEventListener("pointerdown", (e) => startDirectoryResize(e, dir));
      directory.append(handle);
    }
  }

  function ensureRail() {
    if (rail) return rail;
    document.querySelectorAll(`#${APP_ID}`).forEach((el) => el.remove());

    rail = createEl("nav", "cqr-rail cqr-rail-viewport", null, { id: APP_ID, "aria-hidden": "true" });
    rail.hidden = true;
    directory = createEl("aside", "cqr-directory", null, { "aria-label": "All user questions" });
    directory.hidden = true;
    directoryButtonTrigger = document.createElement("div");
    directoryButtonTrigger.className = "cqr-menu-trigger";
    directoryButton = document.createElement("button");
    directoryButton.type = "button";
    directoryButton.className = "cqr-menu-button";
    directoryButton.title = "Questions";
    directoryButton.setAttribute("aria-label", "Open question directory");
    directoryButton.innerHTML = "<span></span><span></span><span></span>";
    document.documentElement.append(rail, directory, directoryButtonTrigger, directoryButton);

    for (const el of [directoryButtonTrigger, directoryButton]) {
      el.addEventListener("mouseenter", showDirectoryButton);
      el.addEventListener("mouseleave", scheduleHideDirectoryButton);
      el.addEventListener("click", (event) => toggleDirectory(undefined, { userInitiated: Boolean(event?.isTrusted) }));
    }
    document.addEventListener("pointerdown", (event) => {
      if (!directory || directory.hidden) return;
      if (directoryButton?.contains(event.target) || directoryButtonTrigger?.contains(event.target) || rail?.contains(event.target)) return;
      if (directory.contains(event.target) && isDirectoryInteractiveTarget(event.target)) return;
      toggleDirectory(false);
    }, true);
    return rail;
  }

  function showToast(message, isError = false) {
    const toast = document.createElement("div");
    toast.className = `cqr-toast${isError ? " is-error" : ""}`;
    toast.textContent = message;
    document.documentElement.append(toast);
    window.setTimeout(() => toast.remove(), 2400);
  }

  function toggleDirectory(forceOpen, { userInitiated = false } = {}) {
    if (!directory || questions.length === 0) return;
    const shouldOpen = forceOpen ?? directory.hidden;
    directory.hidden = !shouldOpen;
    directoryButton?.classList.toggle("is-active", shouldOpen);
    if (shouldOpen) {
      showDirectoryButton();
      syncOfficialNavigationQuestions({ render: false, persist: true });
      renderDirectory();
      if (userInitiated && !captureCompleted && !isCapturingFullConversation && !isChatGeneratingResponse()) {
        const container = findChatScrollContainer({ force: true });
        if (getScrollHeight(container) > getClientHeight(container) * 1.35 && autoCollectAttemptedConvId !== currentConversationId) {
          autoCollectAttemptedConvId = currentConversationId;
          captureFullConversation({ silent: true, isAuto: true });
        }
      }
    } else {
      scheduleHideDirectoryButton();
    }
  }

  function createReportIssueEntry() {
    const wrapper = document.createElement("div");
    wrapper.className = "cqr-feedback-row";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cqr-feedback-button";
    button.textContent = "反馈问题 / Report Issue";
    button.addEventListener("click", () => window.open(GITHUB_ISSUE_URL, "_blank", "noopener,noreferrer"));
    wrapper.append(button);
    return wrapper;
  }

  function showDirectoryButton() {
    window.clearTimeout(hideDirectoryButtonTimer);
    directoryButton?.classList.add("is-visible");
  }

  function scheduleHideDirectoryButton() {
    window.clearTimeout(hideDirectoryButtonTimer);
    hideDirectoryButtonTimer = window.setTimeout(() => {
      if (!directory || !directory.hidden) return;
      directoryButton?.classList.remove("is-visible");
    }, 260);
  }

  // --- Clean 3-Stage Cancellable Question Locator (replaces 1,130L spaghetti) ---
  function textsLikelyMatch(a, b) {
    const left = normalizeQuestionText(a);
    const right = normalizeQuestionText(b);
    if (!left || !right) return false;
    if (left === right) return true;
    const lh = left.slice(0, 80);
    const rh = right.slice(0, 80);
    return lh.length >= 12 && rh.length >= 12 && (left.startsWith(rh) || right.startsWith(lh) || left.includes(rh) || right.includes(lh));
  }

  function escapeCssAttrValue(value) {
    const str = String(value || "");
    if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(str);
    return str.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function findQuestionInLoadedTurn(question) {
    if (!Number.isFinite(question.turnNumber)) return null;
    const turn = document.querySelector(`[data-testid="conversation-turn-${question.turnNumber}"]`)
      || Array.from(document.querySelectorAll(STRICT_CONVERSATION_TURN_SELECTOR))
        .find((t) => getConversationTurnNumber(t) === question.turnNumber);
    if (!turn || !isLikelyUserTurn(turn)) return null;
    const el = resolveUserMessageElementFromTurn(turn);
    if (!el) return null;
    const text = normalizeQuestionText(getMessageText(el));
    if (!textsLikelyMatch(text, question.text)) return null;
    const existing = questions.find((q) => q.id === question.id);
    return { ...(existing || question), text, element: getQuestionScrollTarget(el), loaded: true };
  }

  function findLoadedQuestionMatch(targetQuestion) {
    return findQuestionByStableIdentity(questions.filter((q) => q.loaded && q.element?.isConnected !== false && q.element), targetQuestion)
      || findQuestionInLoadedTurn(targetQuestion);
  }

  function findLatestQuestionForElement(element, fallbackQuestion = null) {
    const id = element?.dataset?.questionId;
    const qIdx = Number(element?.dataset?.questionIndex);
    const turnNo = Number(element?.dataset?.turnNumber);
    const exactHash = element?.dataset?.exactHash;
    const hash = element?.dataset?.hash;
    return (id && questions.find((q) => q.id === id))
      || (Number.isFinite(turnNo) && questions.find((q) => q.turnNumber === turnNo))
      || (Number.isFinite(qIdx) && exactHash && questions.find((q) => q.index === qIdx && (q.exactHash || hashFullQuestionText(q.text)) === exactHash))
      || (exactHash && questions.find((q) => (q.exactHash || hashFullQuestionText(q.text)) === exactHash))
      || (hash && questions.find((q) => (q.hash || hashQuestionText(q.text)) === hash))
      || findQuestionByStableIdentity(questions, fallbackQuestion)
      || fallbackQuestion;
  }

  function getLocateCandidates(question, container) {
    const maxTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
    const offset = clampNumber(getClientHeight(container) * 0.14, 72, 120);
    const raw = [];

    if (hasReliableQuestionAnchor(question)) {
      const storedMax = Math.max(1, (question.anchorScrollHeight || 0) - (question.anchorClientHeight || 0));
      const scale = storedMax > 1 ? Math.max(1, maxTop) / storedMax : 1;
      const heightDrifted = Math.abs(scale - 1) > 0.12;
      if (heightDrifted) {
        // Freshly opened chat has different estimated height: prioritize proportional ratio before raw px
        if (isFiniteNumber(question.anchorTargetRatio)) raw.push(question.anchorTargetRatio * maxTop);
        if (isFiniteNumber(question.anchorTargetScrollTop)) raw.push(question.anchorTargetScrollTop * scale, question.anchorTargetScrollTop);
        if (isFiniteNumber(question.anchorRatio)) raw.push(question.anchorRatio * maxTop - offset);
        if (isFiniteNumber(question.anchorTop)) raw.push(question.anchorTop * scale - offset, question.anchorTop - offset);
      } else {
        if (isFiniteNumber(question.anchorTargetScrollTop)) raw.push(question.anchorTargetScrollTop, question.anchorTargetScrollTop * scale);
        if (isFiniteNumber(question.anchorTargetRatio)) raw.push(question.anchorTargetRatio * maxTop);
        if (isFiniteNumber(question.anchorTop)) raw.push(question.anchorTop - offset);
        if (isFiniteNumber(question.anchorScrollTop)) raw.push(question.anchorScrollTop, question.anchorScrollTop * scale);
        if (isFiniteNumber(question.anchorRatio)) raw.push(question.anchorRatio * maxTop - offset);
      }
    }

    // Neighbor anchor interpolation + index estimate
    const anchored = questions.filter(hasReliableQuestionAnchor);
    let prev = null;
    let next = null;
    for (const item of anchored) {
      if (item.index < question.index && (!prev || item.index > prev.index)) prev = item;
      if (item.index > question.index && (!next || item.index < next.index)) next = item;
    }
    const topOf = (item) => {
      const sm = Math.max(1, (item.anchorScrollHeight || 0) - (item.anchorClientHeight || 0));
      const sc = sm > 1 && Math.abs(maxTop / sm - 1) > 0.12 ? maxTop / sm : 1;
      if (isFiniteNumber(item.anchorRatio) && sc !== 1) return item.anchorRatio * maxTop;
      return isFiniteNumber(item.anchorTop) ? item.anchorTop * sc : item.anchorRatio * maxTop;
    };
    if (prev && next) {
      const r = (question.index - prev.index) / Math.max(1, next.index - prev.index);
      raw.push(topOf(prev) + (topOf(next) - topOf(prev)) * r - offset);
    } else if (prev) {
      raw.push(topOf(prev) + (question.index - prev.index) * (maxTop / Math.max(1, questions.length - 1)) - offset);
    } else if (next) {
      raw.push(topOf(next) - (next.index - question.index) * (maxTop / Math.max(1, questions.length - 1)) - offset);
    }

    const indexRatio = questions.length > 1 ? (Math.max(1, question.index || 1) - 1) / (questions.length - 1) : 0;
    raw.push(indexRatio * maxTop - offset);
    if ((question.index || 1) <= 3) raw.push(0);
    if ((question.index || 1) >= questions.length - 2) raw.push(maxTop);

    return Array.from(new Set(raw.filter(Number.isFinite).map((v) => clampNumber(Math.round(v), 0, maxTop))));
  }

  function getLoadedRange() {
    let minIdx = Infinity, maxIdx = -Infinity;
    for (const q of questions) {
      if (q.loaded && q.element instanceof Element && q.element.isConnected !== false) {
        if (q.index < minIdx) minIdx = q.index;
        if (q.index > maxIdx) maxIdx = q.index;
      }
    }
    return minIdx <= maxIdx ? { minIndex: minIdx, maxIndex: maxIdx } : null;
  }

  function getVisibleTurnRange() {
    let minTurn = Infinity, maxTurn = -Infinity;
    for (const t of document.querySelectorAll(STRICT_CONVERSATION_TURN_SELECTOR)) {
      const num = getConversationTurnNumber(t);
      if (!Number.isFinite(num)) continue;
      const r = t.getBoundingClientRect();
      if (r.bottom > -200 && r.top < window.innerHeight + 200) {
        if (num < minTurn) minTurn = num;
        if (num > maxTurn) maxTurn = num;
      }
    }
    return minTurn <= maxTurn ? { minTurn, maxTurn } : null;
  }

  const SR_ROLE_PREFIX_RE = /^(?:你说：|You said:|ChatGPT 说：|ChatGPT said:)\s*/i;
  const DIRECT_USER_BUBBLE_SELECTOR = '[data-user-message-bubble="true"], [data-message-author-role="user"], [data-chatgpt-search-unit-key$=":user"], [data-content-search-unit-key$=":user"]';

  function findTargetElementFast(target, container) {
    if (!target) return null;

    // Pass 1: O(1) direct attribute selector lookup (0.03ms, zero reflows)
    if (Number.isFinite(target.turnNumber)) {
      const turnNode = document.querySelector(`[data-testid="conversation-turn-${target.turnNumber}"]`);
      if (turnNode && !turnNode.closest(`#${APP_ID}`) && isLikelyUserTurn(turnNode)) {
        const el = resolveUserMessageElementFromTurn(turnNode) || turnNode;
        if (el) return el;
      }
    }
    if (target.elementKey) {
      const ek = String(target.elementKey);
      if (ek.startsWith("message:")) {
        const msgId = ek.slice(8);
        if (msgId) {
          const hit = document.querySelector(`[data-message-id="${escapeCssAttrValue(msgId)}"]`);
          if (hit && !hit.closest(`#${APP_ID}`) && !isInsideComposerOrCqr(hit)) return hit;
        }
      } else if (ek.startsWith("search-unit:")) {
        const unitKey = ek.slice(12);
        if (unitKey) {
          const esc = escapeCssAttrValue(unitKey);
          const hit = document.querySelector(`[data-chatgpt-search-unit-key="${esc}"], [data-content-search-unit-key="${esc}"]`);
          if (hit && !hit.closest(`#${APP_ID}`) && !isInsideComposerOrCqr(hit)) {
            return resolveUserMessageElementFromTurn(hit) || hit;
          }
        }
      }
    }

    // Pass 2: Lightweight direct user-bubble scan (NO full getUserMessages() or reflows on unique hits)
    const targetNorm = normalizeQuestionText(target.text).replace(SR_ROLE_PREFIX_RE, "");
    if (!targetNorm) return null;
    const targetExactHash = hashFullQuestionText(targetNorm);
    const directCandidates = Array.from(document.querySelectorAll(DIRECT_USER_BUBBLE_SELECTOR));

    const matchNodes = (rawList) => {
      if (!rawList.length) return null;
      const byTurn = new Map();
      for (const raw of rawList) {
        if (!(raw instanceof Element) || raw.closest(`#${APP_ID}`) || isInsideComposerOrCqr(raw)) continue;
        const turn = getConversationTurn(raw);
        const bubble = raw.matches('[data-user-message-bubble="true"]')
          ? raw
          : (raw.querySelector?.('[data-user-message-bubble="true"]') || raw);
        const existing = byTurn.get(turn);
        if (!existing || (bubble.matches('[data-user-message-bubble="true"]') && !existing.matches('[data-user-message-bubble="true"]'))) {
          byTurn.set(turn, bubble);
        }
      }

      const exactMatches = [];
      const fuzzyMatches = [];
      for (const node of byTurn.values()) {
        const nodeText = normalizeQuestionText(getMessageText(node)).replace(SR_ROLE_PREFIX_RE, "");
        if (!nodeText) continue;
        if (nodeText === targetNorm || hashFullQuestionText(nodeText) === targetExactHash) {
          exactMatches.push(node);
        } else if (textsLikelyMatch(nodeText, targetNorm) || (targetNorm.length >= 4 && (nodeText.startsWith(targetNorm) || targetNorm.startsWith(nodeText)))) {
          fuzzyMatches.push(node);
        }
      }

      const pickClosest = (list) => {
        if (list.length === 1) return list[0];
        if (list.length > 1 && container && isFiniteNumber(target.anchorTop)) {
          let best = list[0];
          let bestDist = Infinity;
          for (const n of list) {
            const d = Math.abs(getElementTopInContainer(container, n) - target.anchorTop);
            if (d < bestDist) { bestDist = d; best = n; }
          }
          return best;
        }
        return list[0] || null;
      };

      if (exactMatches.length > 0) return pickClosest(exactMatches);
      if (fuzzyMatches.length > 0) return pickClosest(fuzzyMatches);
      return null;
    };

    const fastHit = matchNodes(directCandidates);
    if (fastHit) return fastHit;

    // Pass 3: Complete getUserMessages() fallback (covers role-free bubbles, [data-turn="user"], and modern ChatGPT markup)
    return matchNodes(getUserMessages());
  }

  function measureMountedWindow(container, target) {
    const useTurns = Number.isFinite(target?.turnNumber);
    const mounted = [];

    if (useTurns) {
      for (const t of document.querySelectorAll(STRICT_CONVERSATION_TURN_SELECTOR)) {
        if (t.closest(`#${APP_ID}`)) continue;
        const num = getConversationTurnNumber(t);
        if (!Number.isFinite(num)) continue;
        mounted.push({ pos: num, el: t });
      }
    }

    if (mounted.length === 0) {
      // Fallback: match mounted user bubbles against known questions index (O(1) map lookup)
      const byKey = new Map();
      const byExact = new Map();
      for (const q of questions) {
        if (isStrongElementKey(q.elementKey) && !byKey.has(q.elementKey)) byKey.set(q.elementKey, q.index);
        const eh = q.exactHash || hashFullQuestionText(q.text);
        if (eh && !byExact.has(eh)) byExact.set(eh, q.index);
      }
      const rawBubbles = document.querySelectorAll(DIRECT_USER_BUBBLE_SELECTOR);
      const sourceNodes = rawBubbles.length > 0 ? rawBubbles : getUserMessages();
      for (const raw of sourceNodes) {
        if (raw.closest(`#${APP_ID}`) || isInsideComposerOrCqr(raw)) continue;
        const sk = getSemanticMessageKey(raw);
        let idx = sk ? byKey.get(sk) : undefined;
        if (idx === undefined) {
          const txt = normalizeQuestionText(getMessageText(raw)).replace(SR_ROLE_PREFIX_RE, "");
          if (txt) idx = byExact.get(hashFullQuestionText(txt));
        }
        if (Number.isFinite(idx)) mounted.push({ pos: idx, el: getQuestionScrollTarget(raw) });
      }
    }

    if (mounted.length === 0) return null;
    mounted.sort((a, b) => a.pos - b.pos);
    const first = mounted[0];
    const last = mounted[mounted.length - 1];
    const targetPos = useTurns ? target.turnNumber : (Number.isFinite(target?.index) ? target.index : null);
    const direction = targetPos === null ? 0 : (targetPos < first.pos ? -1 : targetPos > last.pos ? 1 : 0);

    let firstTop = null;
    let lastTop = null;
    let pxPerUnit = null;
    if (container && first.el instanceof Element && last.el instanceof Element) {
      firstTop = getElementTopInContainer(container, first.el);
      lastTop = getElementTopInContainer(container, last.el);
      const dPos = last.pos - first.pos;
      if (dPos >= 1 && Number.isFinite(firstTop) && Number.isFinite(lastTop) && lastTop > firstTop) {
        const density = (lastTop - firstTop) / dPos;
        if (density >= 15 && density <= 25000) pxPerUnit = density;
      }
    }

    return {
      mode: useTurns ? "turn" : "index",
      sig: `${useTurns ? "t" : "i"}:${first.pos}-${last.pos}:${mounted.length}`,
      minPos: first.pos,
      maxPos: last.pos,
      midPos: (first.pos + last.pos) / 2,
      targetPos,
      direction,
      firstTop,
      lastTop,
      pxPerUnit
    };
  }

  function flashLocatedHighlight(el) {
    if (!(el instanceof Element)) return;
    const bubble = el.matches('[data-user-message-bubble="true"], [data-message-author-role="user"]')
      ? el
      : (el.querySelector?.('[data-user-message-bubble="true"], [data-message-author-role="user"]') || el);
    bubble.classList.remove("cqr-jump-highlight");
    void bubble.offsetWidth;
    bubble.classList.add("cqr-jump-highlight");
    window.setTimeout(() => bubble.classList.remove("cqr-jump-highlight"), 950);
  }

  function findOfficialNavTriggerForQuestion(target) {
    const targetNorm = normalizeQuestionText(target?.text || "").replace(SR_ROLE_PREFIX_RE, "");
    if (!targetNorm) return null;
    const targetExact = hashFullQuestionText(targetNorm);
    const matches = [];
    const navMarkerRe = /(?:question|prompt|user message|问题|提问|用户消息|conversation[^a-z0-9]*(?:nav|map|outline)|thread[^a-z0-9]*(?:nav|map|outline)|navigation|navigator)/i;
    for (const el of document.querySelectorAll('nav button, nav a, [role="navigation"] button, [data-testid*="navigation" i] button, [data-testid*="nav" i] button')) {
      if (el.closest(`#${APP_ID}`) || isInsideComposerOrCqr(el) || el.closest(CONVERSATION_TURN_SELECTOR)) continue;
      let hasNavCtx = false;
      for (let cur = el, d = 0; cur && cur !== document.documentElement && d < 4; d += 1, cur = cur.parentElement) {
        if (navMarkerRe.test(`${cur.getAttribute("aria-label") || ""} ${cur.getAttribute("data-testid") || ""}`)) { hasNavCtx = true; break; }
      }
      if (!hasNavCtx) continue;
      for (const label of getElementLabelValues(el)) {
        const norm = normalizeOfficialQuestionNavigationText(label);
        if (norm && hashFullQuestionText(norm) === targetExact) {
          matches.push(el);
          break;
        }
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function alignElementPinpoint(el) {
    if (!(el instanceof Element) || !el.isConnected) return;
    if (typeof el.scrollIntoView === "function") {
      try { el.scrollIntoView({ block: "start", behavior: "instant" }); } catch {
        try { el.scrollIntoView({ block: "start", behavior: "auto" }); } catch {}
      }
    }
    jumpElementToView(el);
  }

  function finishLocatedQuestion(found, fallbackQuestion, token = activeLocateToken) {
    if (!found?.element) return false;
    const el = found.element;
    alignElementPinpoint(el);
    flashLocatedHighlight(el);
    const container = findChatScrollContainer();
    if (container && el instanceof Element) {
      Object.assign(found, getQuestionPositionAnchor(container, el));
    }
    setActiveQuestion(found.id || fallbackQuestion?.id || activeQuestionId);

    // Same-frame ResizeObserver + multi-stage layout-settle lock (auto-yields immediately on user scroll)
    let userMoved = false;
    let resizeObs = null;
    const cleanupLock = () => {
      window.removeEventListener("wheel", onUserScroll, true);
      window.removeEventListener("touchstart", onUserScroll, true);
      resizeObs?.disconnect();
      resizeObs = null;
    };
    const onUserScroll = () => { userMoved = true; cleanupLock(); };
    window.addEventListener("wheel", onUserScroll, { passive: true, capture: true, once: true });
    window.addEventListener("touchstart", onUserScroll, { passive: true, capture: true, once: true });

    const realignIfDrifted = (finalCheck) => {
      if (finalCheck) cleanupLock();
      if (userMoved || token !== activeLocateToken) return;
      if (el instanceof Element && el.isConnected) {
        const rect = el.getBoundingClientRect();
        const desired = clampNumber(window.innerHeight * 0.14, 72, 120);
        if (Math.abs(rect.top - desired) > 32) {
          alignElementPinpoint(el);
          const sc = findChatScrollContainer();
          if (sc) Object.assign(found, getQuestionPositionAnchor(sc, el));
        }
      }
      if (finalCheck) {
        scanLoadedUserQuestions({ render: false, persist: true, silent: true });
      }
      updateActiveDot();
    };

    if (typeof ResizeObserver !== "undefined" && container instanceof Element) {
      const watchNode = container.firstElementChild || container;
      let resizeRaf = false;
      resizeObs = new ResizeObserver(() => {
        if (userMoved || token !== activeLocateToken || resizeRaf) return;
        resizeRaf = true;
        requestAnimationFrame(() => {
          resizeRaf = false;
          realignIfDrifted(false);
        });
      });
      try { resizeObs.observe(watchNode); } catch { resizeObs = null; }
    }

    requestAnimationFrame(() => realignIfDrifted(false));
    window.setTimeout(() => realignIfDrifted(false), 120);
    window.setTimeout(() => realignIfDrifted(false), 320);
    window.setTimeout(() => realignIfDrifted(true), 680);
    return true;
  }

  function scrollAndWaitForTarget(container, top, resolveTarget, target, token, maxWaitMs, { allowEarlyExit = true, skipScroll = false } = {}) {
    const prevTop = getScrollTop(container);
    const maxTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
    const clamped = clampNumber(Math.round(top), 0, maxTop);
    const scrollTarget = isPageScroller(container) ? window : container;
    const beforeWin = allowEarlyExit ? measureMountedWindow(container, target) : null;
    const beforeSig = beforeWin?.sig || "";

    let sawScroll = skipScroll || Math.abs(clamped - prevTop) < 2;
    let sawMutation = false;
    const markScroll = () => { sawScroll = true; };
    scrollTarget.addEventListener("scroll", markScroll, { passive: true, capture: true });
    if (!skipScroll) {
      setScrollTop(container, clamped);
      if (!isPageScroller(container)) container.scrollTop = clamped;
    }

    return new Promise((resolve) => {
      let settled = false;
      let obs = null;
      let timer = null;
      let earlyTimer = null;
      let nudge = null;
      let rafQueued = false;

      const finish = (val) => {
        if (settled) return;
        settled = true;
        obs?.disconnect();
        scrollTarget.removeEventListener("scroll", markScroll, true);
        window.clearTimeout(nudge);
        window.clearTimeout(earlyTimer);
        window.clearTimeout(timer);
        resolve(val);
      };

      const checkNow = () => {
        if (settled) return true;
        if (token !== activeLocateToken) { finish({ hit: null, aborted: true }); return true; }
        const hit = resolveTarget();
        if (hit?.element) { finish({ hit, obs: null }); return true; }

        // Early-exit: once the virtualizer has mounted a NEW window clearly above/below target, stop waiting immediately!
        if (allowEarlyExit && sawMutation) {
          const curWin = measureMountedWindow(container, target);
          if (curWin && curWin.sig !== beforeSig && curWin.direction !== 0) {
            window.clearTimeout(earlyTimer);
            earlyTimer = window.setTimeout(() => {
              if (settled) return;
              const lastHit = resolveTarget();
              if (lastHit?.element) { finish({ hit: lastHit, obs: null }); return; }
              finish({ hit: null, earlyExit: true, obs: measureMountedWindow(container, target) || curWin });
            }, 14);
          }
        }
        return false;
      };

      const scheduleProbe = () => {
        if (settled || rafQueued) return;
        rafQueued = true;
        requestAnimationFrame(() => {
          rafQueued = false;
          checkNow();
        });
      };

      const observeRoot = isPageScroller(container) ? document.body : container;
      if (observeRoot && typeof MutationObserver !== "undefined") {
        obs = new MutationObserver(() => {
          sawMutation = true;
          scheduleProbe();
        });
        obs.observe(observeRoot, { childList: true, subtree: true });
      }
      if (!sawScroll) {
        nudge = window.setTimeout(() => {
          if (!settled && !sawScroll) {
            try { scrollTarget.dispatchEvent(new Event("scroll", { bubbles: false })); } catch { /* ignore */ }
            scheduleProbe();
          }
        }, 16);
      }
      scheduleProbe();
      timer = window.setTimeout(() => {
        const hit = resolveTarget();
        finish({ hit: hit?.element ? hit : null, obs: hit?.element ? null : measureMountedWindow(container, target) });
      }, maxWaitMs);
    });
  }

  async function locateQuestion(inputQuestion) {
    if (!inputQuestion) return false;
    const token = activeLocateToken + 1;
    activeLocateToken = token;
    isLocatingQuestion = true;

    // Immediately preempt any background auto-capture so it never fights over scrollTop or snaps back
    window.clearTimeout(autoCollectTimer);
    if (isCapturingFullConversation) {
      capturePreemptedByLocate = true;
      cancelFullConversationCapture = true;
    }

    // Auto-yield immediately if user manually takes over scrolling mid-jump
    const abortOnUserScroll = () => {
      if (activeLocateToken === token) activeLocateToken += 1;
    };
    window.addEventListener("wheel", abortOnUserScroll, { passive: true, capture: true, once: true });
    window.addEventListener("touchstart", abortOnUserScroll, { passive: true, capture: true, once: true });

    try {
      const deadline = Date.now() + 8500;
      const locConvId = currentConversationId || getConversationIdFromUrl();
      let target = findQuestionByStableIdentity(questions, inputQuestion) || inputQuestion;
      const container = findChatScrollContainer({ force: true });

      const tryFindFast = () => {
        const direct = findLoadedQuestionMatch(target);
        if (direct?.element && direct.element.isConnected !== false) return direct;
        const domNode = findTargetElementFast(target, container);
        if (domNode) {
          const scrollTarget = getQuestionScrollTarget(domNode);
          target.element = scrollTarget;
          target.loaded = true;
          return { ...target, element: scrollTarget, loaded: true };
        }
        return null;
      };

      const isAborted = () => token !== activeLocateToken || Date.now() > deadline || currentConversationId !== locConvId;

      // Stage 1: Instant O(1) DOM hit (~0.3ms, including content-visibility: auto offscreen turns)
      const immediate = tryFindFast();
      if (token !== activeLocateToken) return false;
      if (finishLocatedQuestion(immediate, target, token)) return true;

      // Stage 1.5: Native official nav 1-hop accelerator (if ChatGPT's right-side nav exposes an exact trigger)
      const officialTrigger = findOfficialNavTriggerForQuestion(target);
      if (officialTrigger) {
        const beforeTop = getScrollTop(container);
        try { officialTrigger.click(); } catch { /* ignore */ }
        const navRes = await scrollAndWaitForTarget(container, beforeTop, tryFindFast, target, token, 180, { allowEarlyExit: true, skipScroll: true });
        if (token !== activeLocateToken) return false;
        if (finishLocatedQuestion(navRes.hit, target, token)) return true;
      }

      const viewport = Math.max(360, getClientHeight(container));
      const budget = (ms) => isChatGeneratingResponse() ? Math.max(ms, 340) : ms;
      const candidates = getLocateCandidates(target, container);
      const isNearHead = (target.index || 1) <= 3;
      const isNearTail = questions.length > 3 && (target.index || 1) >= questions.length - 2;
      const primaryTop = isNearHead ? 0 : (candidates[0] ?? 0);

      // Stage 2: Hop 1 — verified top-pin (for head questions) or best proportional/recorded anchor
      if (primaryTop <= 40) {
        for (let pin = 0; pin < 3 && !isAborted(); pin += 1) {
          forceScrollKnownContainersToTop(container);
          const topRes = await scrollAndWaitForTarget(container, 0, tryFindFast, target, token, budget(pin === 0 ? 320 : 220), { allowEarlyExit: false, skipScroll: true });
          if (token !== activeLocateToken) return false;
          if (finishLocatedQuestion(topRes.hit, target, token)) return true;
          if (getScrollTop(container) < 16 && measureMountedWindow(container, target)) break;
        }
      }

      let res = await scrollAndWaitForTarget(container, primaryTop, tryFindFast, target, token, budget(380), { allowEarlyExit: true });
      if (token !== activeLocateToken) return false;
      if (finishLocatedQuestion(res.hit, target, token)) return true;

      // If virtualizer is momentarily blank at primaryTop, wake it gently instead of abandoning to maxTop/2
      let curObs = res.obs || measureMountedWindow(container, target);
      if (!curObs && !isAborted()) {
        const curT = getScrollTop(container);
        const maxT = Math.max(0, getScrollHeight(container) - getClientHeight(container));
        const wakeTop = clampNumber(curT + (curT < maxT * 0.5 ? 140 : -140), 0, maxT);
        const wakeRes = await scrollAndWaitForTarget(container, wakeTop, tryFindFast, target, token, budget(420), { allowEarlyExit: true });
        if (token !== activeLocateToken) return false;
        if (finishLocatedQuestion(wakeRes.hit, target, token)) return true;
        curObs = wakeRes.obs || measureMountedWindow(container, target);
      }

      // Stage 3: Guided Directional Convergence (Secant + Local On-Screen Density + Dynamic-Height Bisection)
      let low = 0;
      let lastMaxTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
      let high = lastMaxTop;
      let prevObs = null;
      const visited = new Set([Math.round(getScrollTop(container) / 80)]);

      const syncDynamicBounds = () => {
        const maxTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
        if (maxTop > lastMaxTop + 40) {
          const delta = maxTop - lastMaxTop;
          if (high >= lastMaxTop - 200) high = maxTop;
          else high = Math.min(maxTop, high + delta);
        } else if (maxTop < lastMaxTop - 40) {
          high = Math.min(high, maxTop);
          low = Math.min(low, maxTop);
        }
        lastMaxTop = maxTop;
        return maxTop;
      };

      const applyObsBounds = (obs, curTop, maxTop) => {
        if (!obs || obs.direction === 0) return;
        // Never lock [low, high] to [0, 0] or [maxTop, maxTop] when pinned at an edge before top/bottom finishes hydrating
        if (obs.direction < 0 && curTop > 24) high = Math.min(high, Math.max(0, curTop - viewport * 0.15));
        else if (obs.direction > 0 && curTop < maxTop - 24) low = Math.max(low, Math.min(maxTop, curTop + viewport * 0.15));
      };

      const curTop0 = getScrollTop(container);
      const maxTop0 = syncDynamicBounds();
      applyObsBounds(curObs, curTop0, maxTop0);
      if (curObs && curObs.targetPos !== null) prevObs = { top: curTop0, pos: curObs.midPos };

      // If Hop 1 landed inside the right neighborhood (direction === 0), try a gentle local nudge before wider search
      if (curObs && curObs.direction === 0) {
        for (const mult of [0.45, -0.45]) {
          if (isAborted()) return false;
          const localTop = clampNumber(curTop0 + viewport * mult, 0, maxTop0);
          const localRes = await scrollAndWaitForTarget(container, localTop, tryFindFast, target, token, budget(140), { allowEarlyExit: true });
          if (token !== activeLocateToken) return false;
          if (finishLocatedQuestion(localRes.hit, target, token)) return true;
          if (localRes.obs && localRes.obs.direction !== 0) {
            curObs = localRes.obs;
            applyObsBounds(curObs, getScrollTop(container), syncDynamicBounds());
            break;
          }
        }
      }

      for (let hop = 0; hop < 8 && !isAborted(); hop += 1) {
        const maxTop = syncDynamicBounds();
        const curTop = getScrollTop(container);
        if (!curObs) curObs = measureMountedWindow(container, target);

        let nextTop = null;
        if (curObs && curObs.direction !== 0 && curObs.targetPos !== null) {
          // 1) Local on-screen density extrapolation (single-hop convergence even on 1st directional jump!)
          if (curObs.pxPerUnit && Number.isFinite(curObs.firstTop) && Number.isFinite(curObs.lastTop)) {
            const offset = clampNumber(viewport * 0.14, 72, 120);
            const pred = curObs.direction < 0
              ? curObs.firstTop - (curObs.minPos - curObs.targetPos) * curObs.pxPerUnit - offset
              : curObs.lastTop + (curObs.targetPos - curObs.maxPos) * curObs.pxPerUnit - offset;
            if (Number.isFinite(pred) && pred >= low - viewport && pred <= high + viewport) {
              nextTop = clampNumber(Math.round(pred), low, high);
            }
          }
          // 2) Two-point secant slope refinement across hops
          if (prevObs && Math.abs(curObs.midPos - prevObs.pos) >= 0.5 && Math.abs(curTop - prevObs.top) >= 80) {
            const slope = (curTop - prevObs.top) / (curObs.midPos - prevObs.pos);
            if (slope > 15 && slope < 25000) {
              const secant = curTop + (curObs.targetPos - curObs.midPos) * slope;
              if (secant >= low && secant <= high) nextTop = Math.round(secant);
            }
          }
        }

        // 3) Alternate recorded candidate (if unvisited & within [low, high])
        if (nextTop === null && hop < candidates.length - 1) {
          const alt = candidates[hop + 1];
          if (alt >= low && alt <= high && !visited.has(Math.round(alt / 80))) nextTop = alt;
        }

        // 4) Strict bisection fallback (only when we have a directional observation; avoid bouncing blank top to middle)
        if (nextTop === null) {
          if (!curObs && (isNearHead || isNearTail)) break;
          nextTop = low < high
            ? Math.round((low + high) / 2)
            : clampNumber(curTop + (curObs?.direction || (hop % 2 === 0 ? -1 : 1)) * viewport * 1.4, 0, maxTop);
        }

        const bucket = Math.round(nextTop / 80);
        if (visited.has(bucket) || Math.abs(nextTop - curTop) < 30) {
          const dir = curObs?.direction || (hop % 2 === 0 ? -1 : 1);
          nextTop = clampNumber(curTop + dir * viewport * 1.1, 0, maxTop);
        }
        if (visited.has(Math.round(nextTop / 80)) && Math.abs(nextTop - curTop) < 20) break;
        visited.add(Math.round(nextTop / 80));

        if (curObs && curObs.targetPos !== null) prevObs = { top: curTop, pos: curObs.midPos };

        const hopRes = await scrollAndWaitForTarget(container, nextTop, tryFindFast, target, token, budget(200), { allowEarlyExit: true });
        if (token !== activeLocateToken) return false;
        if (finishLocatedQuestion(hopRes.hit, target, token)) return true;

        curObs = hopRes.obs || measureMountedWindow(container, target);
        applyObsBounds(curObs, getScrollTop(container), syncDynamicBounds());
        if (high - low < viewport * 0.25 && curObs?.direction === 0) break;
      }

      // Stage 4: Guaranteed Adaptive-Stride Progressive Sweep (same proven engine as captureFullConversation — never gives up!)
      if (!isAborted()) {
        const startFromTop = (target.index || 1) <= Math.max(2, Math.ceil(questions.length / 2));
        const cancelSweep = () => isAborted();

        const runEdgeSweep = async (fromTop) => {
          if (fromTop) {
            let prevH = getScrollHeight(container);
            for (let i = 0; i < 4 && !isAborted(); i += 1) {
              await scrollAndSettle(container, 0, locConvId, {
                quietMs: 24,
                mutationQuietMs: 10,
                maxMs: 240,
                scrollFn: () => forceScrollKnownContainersToTop(container),
                shouldCancel: cancelSweep
              });
              if (token !== activeLocateToken) return false;
              const topHit = tryFindFast();
              if (finishLocatedQuestion(topHit, target, token)) return true;
              const h = getScrollHeight(container);
              if (getScrollTop(container) < 10 && Math.abs(h - prevH) < 5) break;
              prevH = h;
            }
          } else {
            const endTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
            await scrollAndSettle(container, endTop, locConvId, {
              quietMs: 28,
              mutationQuietMs: 12,
              maxMs: 260,
              shouldCancel: cancelSweep
            });
            if (token !== activeLocateToken) return false;
            const botHit = tryFindFast();
            if (finishLocatedQuestion(botHit, target, token)) return true;
          }

          let lastSweepTop = -1;
          let lastSweepH = getScrollHeight(container);
          let stagnant = 0;
          for (let step = 0; step < 120 && !isAborted() && stagnant < 2; step += 1) {
            const curTop = getScrollTop(container);
            const maxTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
            const stride = computeAdaptiveCaptureStride(container);
            const nextTop = fromTop
              ? Math.min(maxTop, curTop + stride)
              : Math.max(0, curTop - stride);
            await scrollAndSettle(container, nextTop, locConvId, {
              quietMs: 22,
              fallbackQuietMs: 54,
              mutationQuietMs: 8,
              maxMs: 220,
              shouldCancel: cancelSweep
            });
            if (token !== activeLocateToken) return false;
            const hit = tryFindFast();
            if (finishLocatedQuestion(hit, target, token)) return true;

            const afterTop = getScrollTop(container);
            const afterH = getScrollHeight(container);
            const atEdge = fromTop ? isAtBottom(container) : afterTop <= 8;
            const unmoved = Math.abs(afterTop - lastSweepTop) < 5 && Math.abs(afterH - lastSweepH) < 5;
            stagnant = unmoved ? stagnant + 1 : 0;
            if (atEdge && unmoved) stagnant += 1;
            lastSweepTop = afterTop;
            lastSweepH = afterH;
          }
          return false;
        };

        if (await runEdgeSweep(startFromTop)) return true;
        if (!isAborted() && await runEdgeSweep(!startFromTop)) return true;
      }

      // Final calm settle at best anchor (never thrash page blank white)
      if (token !== activeLocateToken) return false;
      const finalRes = await scrollAndWaitForTarget(container, primaryTop, tryFindFast, target, token, budget(380), { allowEarlyExit: false });
      if (token !== activeLocateToken) return false;
      if (finishLocatedQuestion(finalRes.hit, target, token)) return true;

      setActiveQuestion(target.id);
      showToast("已跳转到记录位置附近（该段落尚未完全加载）", true);
      return false;
    } finally {
      window.removeEventListener("wheel", abortOnUserScroll, true);
      window.removeEventListener("touchstart", abortOnUserScroll, true);
      if (activeLocateToken === token) isLocatingQuestion = false;
    }
  }

  function setActiveQuestion(questionId) {
    activeQuestionId = questionId;
    directory?.querySelectorAll(".cqr-directory-item").forEach((item) => {
      const active = item.dataset.questionId === questionId;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-current", active ? "true" : "false");
    });
  }

  function updateActiveDot() {
    if (questions.length === 0) { setActiveQuestion(null); return; }
    const anchorY = Math.min(window.innerHeight * 0.35, 260);
    let nextQuestion = questions.find((q) => q.loaded && q.element instanceof Element && q.element.isConnected) || null;
    for (const q of questions) {
      if (!q.loaded || !(q.element instanceof Element) || !q.element.isConnected) continue;
      if (q.element.getBoundingClientRect().top <= anchorY) nextQuestion = q;
    }
    setActiveQuestion(nextQuestion?.id || null);
  }

  function renderQuestionUi() {
    const root = ensureRail();
    const qSig = questions.map((q) => `${q.id}:${q.index}:${q.loaded ? 1 : 0}:${isQuestionNavigable(q) ? 1 : 0}:${q.anchorVersion || ""}:${q.turnNumber || ""}:${Math.round(q.anchorTop || -1)}:${Math.round(q.anchorTargetScrollTop || -1)}`).join("|");
    const mSig = directory && !directory.hidden
      ? getLoadedMessages().map((m) => `${m.key}:${hashFullQuestionText(m.text)}`).join("|")
      : "";
    const renderSig = `${qSig}::menu-only::${mSig}`;
    if (lastRenderedQuestionSignature && renderSig === lastRenderedQuestionSignature) return;
    lastRenderedQuestionSignature = renderSig;

    root.hidden = true;
    if (directoryButton) directoryButton.hidden = questions.length === 0;
    if (directoryButtonTrigger) directoryButtonTrigger.hidden = questions.length === 0;
    if (directory) {
      directory.hidden = directory.hidden || questions.length === 0;
      renderDirectory();
    }
    updateActiveDot();
  }

  // --- Deep Capture (Bounded & Route-Safe) ---
  function forceScrollKnownContainersToTop(container) {
    setScrollTop(window, 0);
    setScrollTop(document.scrollingElement || document.documentElement, 0);
    if (container && !isPageScroller(container)) setScrollTop(container, 0);
    const seen = new Set();
    for (const msg of getUserMessages()) {
      for (const sc of getScrollableContainers(msg)) {
        if (!seen.has(sc)) { seen.add(sc); setScrollTop(sc, 0); }
      }
    }
  }

  function scrollAndSettle(container, nextTop, expectedConvId, { quietMs = 24, fallbackQuietMs = 52, mutationQuietMs = 8, maxMs = 260, scrollFn = null, shouldCancel = null } = {}) {
    const isCancelled = () => (shouldCancel ? shouldCancel() : (cancelFullConversationCapture || currentConversationId !== expectedConvId));
    return new Promise((resolve) => {
      if (isCancelled()) { resolve(); return; }
      const prevTop = getScrollTop(container);
      const scrollTarget = isPageScroller(container) ? window : container;
      const root = isPageScroller(container) ? document.body : container;
      let done = false;
      let sawScroll = !scrollFn && Math.abs(nextTop - prevTop) < 2;
      let sawMutation = false;
      let quietTimer = null;
      let nudgeTimer = null;
      let maxTimer = null;
      let obs = null;

      const finish = () => {
        if (done) return;
        done = true;
        obs?.disconnect();
        scrollTarget.removeEventListener("scroll", onScroll, true);
        window.clearTimeout(nudgeTimer);
        window.clearTimeout(quietTimer);
        window.clearTimeout(maxTimer);
        resolve();
      };

      const armQuiet = (overrideMs) => {
        if (isCancelled()) { finish(); return; }
        window.clearTimeout(quietTimer);
        const waitMs = overrideMs !== undefined ? overrideMs : (sawMutation ? mutationQuietMs : quietMs);
        quietTimer = window.setTimeout(finish, waitMs);
      };

      const onScroll = () => { sawScroll = true; armQuiet(); };

      if (root && typeof MutationObserver !== "undefined") {
        obs = new MutationObserver(() => { sawMutation = true; armQuiet(); });
        obs.observe(root, { childList: true, subtree: true });
      }
      scrollTarget.addEventListener("scroll", onScroll, { passive: true, capture: true });

      if (scrollFn) {
        scrollFn();
      } else {
        setScrollTop(container, nextTop);
        if (!isPageScroller(container)) container.scrollTop = nextTop;
      }

      const moved = Math.abs(getScrollTop(container) - prevTop) >= 2;
      if (!moved) {
        sawScroll = true;
        armQuiet();
      } else {
        // If the browser coalesces/delays the scroll event (busy tab, background tab, or headless), nudge scroll listeners after 1 frame.
        nudgeTimer = window.setTimeout(() => {
          nudgeTimer = null;
          if (!done && !sawScroll && !sawMutation) {
            try {
              scrollTarget.dispatchEvent(new Event("scroll", { bubbles: false }));
            } catch { /* ignore */ }
            if (!done && !sawScroll && !sawMutation) armQuiet(fallbackQuietMs);
          }
        }, 16);
      }
      maxTimer = window.setTimeout(finish, maxMs);
    });
  }

  function getLoadedSpanBounds(container) {
    const loadedNodes = getUserMessages();
    if (loadedNodes.length === 0) return null;
    const firstTop = getElementTopInContainer(container, loadedNodes[0]);
    const lastTop = getElementTopInContainer(container, loadedNodes[loadedNodes.length - 1]);
    return { count: loadedNodes.length, firstTop, lastTop, span: lastTop - firstTop };
  }

  function computeAdaptiveCaptureStride(container, bounds = null) {
    const viewport = Math.max(360, getClientHeight(container));
    const info = bounds || getLoadedSpanBounds(container);
    if (info && info.count >= 4 && Number.isFinite(info.span) && info.span > viewport * 1.1) {
      return Math.round(clampNumber(info.span * 0.62, viewport * 0.85, viewport * 2.5));
    }
    return Math.max(380, Math.round(viewport * 0.85));
  }

  async function captureFullConversation(options = {}) {
    const { silent = false, isAuto = false } = options && typeof options === "object" && !("isTrusted" in options) ? options : {};
    if (isCapturingFullConversation) {
      if (!isAuto) {
        cancelFullConversationCapture = true;
        captureStatusMessage = `正在取消采集 (${questions.length})`;
        renderDirectory();
      }
      return;
    }

    const captureConvId = currentConversationId || getConversationIdFromUrl();
    const container = findChatScrollContainer({ force: true });
    const originalScrollTop = getScrollTop(container);
    isCapturingFullConversation = true;
    cancelFullConversationCapture = false;
    capturePreemptedByLocate = false;
    activeFullScanOrder = [];
    activeFullScanOrderSet = new Set();
    captureCompleted = false;
    captureStatusMessage = `采集中 ${questions.length}`;
    if (!silent) renderDirectory();

    const cancelOnUserInput = () => { cancelFullConversationCapture = true; };
    if (isAuto) {
      window.addEventListener("wheel", cancelOnUserInput, { passive: true, capture: true, once: true });
      window.addEventListener("touchstart", cancelOnUserInput, { passive: true, capture: true, once: true });
    }

    const shouldAbort = () => cancelFullConversationCapture || currentConversationId !== captureConvId || getConversationIdFromUrl() !== captureConvId;

    try {
      // Fast top settle (scroll listener attached before snap so virtualizer scroll event is guaranteed)
      let prevHeight = getScrollHeight(container);
      for (let i = 0; i < 4 && !shouldAbort(); i += 1) {
        await scrollAndSettle(container, 0, captureConvId, {
          quietMs: 20,
          mutationQuietMs: 10,
          maxMs: 220,
          scrollFn: () => forceScrollKnownContainersToTop(container)
        });
        if (shouldAbort()) break;
        scanLoadedUserQuestions({ render: false, persist: false, silent: true });
        const h = getScrollHeight(container);
        if (getScrollTop(container) < 10 && Math.abs(h - prevHeight) < 5) break;
        prevHeight = h;
      }

      let lastTop = -1;
      let lastHeight = getScrollHeight(container);
      let stableCount = 0;
      let lastUiFlushAt = 0;
      let lastRenderedBounds = getLoadedSpanBounds(container);
      let lastRenderedTop = getScrollTop(container);

      for (let step = 0; step < 300 && !shouldAbort() && stableCount < 2; step += 1) {
        const beforeTop = getScrollTop(container);
        const maxTop = Math.max(0, getScrollHeight(container) - getClientHeight(container));
        const stride = computeAdaptiveCaptureStride(container, lastRenderedBounds);
        const nextTop = Math.min(maxTop, beforeTop + stride);
        const atBottomNow = nextTop >= maxTop - 24;
        await scrollAndSettle(container, nextTop, captureConvId, {
          quietMs: atBottomNow ? 36 : 22,
          fallbackQuietMs: atBottomNow ? 70 : 54,
          mutationQuietMs: atBottomNow ? 14 : 8,
          maxMs: atBottomNow ? 260 : 220
        });
        if (shouldAbort()) break;
        scanLoadedUserQuestions({ render: false, persist: false, silent: true });

        // Zero-gap guarantee: if virtualizer jumped past the last rendered window's bottom, sweep the gap cleanly
        let curBounds = getLoadedSpanBounds(container);
        const boundsMoved = Boolean(
          curBounds && (!lastRenderedBounds || Math.abs(curBounds.firstTop - lastRenderedBounds.firstTop) > 10 || Math.abs(curBounds.lastTop - lastRenderedBounds.lastTop) > 10)
        );
        if (lastRenderedBounds && curBounds && curBounds.firstTop > lastRenderedBounds.lastTop + 20 && nextTop - lastRenderedTop > 200) {
          const fillStep = Math.max(360, Math.round(getClientHeight(container) * 0.9));
          for (let pos = lastRenderedTop + fillStep; pos < nextTop - 60 && !shouldAbort(); pos += fillStep) {
            await scrollAndSettle(container, pos, captureConvId, { quietMs: 24, fallbackQuietMs: 56, mutationQuietMs: 10, maxMs: 220 });
            if (shouldAbort()) break;
            scanLoadedUserQuestions({ render: false, persist: false, silent: true });
          }
          await scrollAndSettle(container, nextTop, captureConvId, { quietMs: 24, fallbackQuietMs: 56, mutationQuietMs: 10, maxMs: 220 });
          if (!shouldAbort()) {
            scanLoadedUserQuestions({ render: false, persist: false, silent: true });
            curBounds = getLoadedSpanBounds(container);
          }
        }
        if (boundsMoved) {
          lastRenderedBounds = curBounds;
          lastRenderedTop = getScrollTop(container);
        }

        const now = Date.now();
        if (directory && !directory.hidden && now - lastUiFlushAt > 80) {
          lastUiFlushAt = now;
          const countEl = directory.querySelector(".cqr-scan-bar-count");
          if (countEl) countEl.textContent = `采集中 ${questions.length}`;
        }

        const curTop = getScrollTop(container);
        const curH = getScrollHeight(container);
        const unmoved = Math.abs(curTop - lastTop) < 5 && Math.abs(curH - lastHeight) < 5;
        stableCount = unmoved ? stableCount + 1 : 0;
        lastTop = curTop;
        lastHeight = curH;
        if (isAtBottom(container) && unmoved) stableCount += 1;
      }

      if (currentConversationId === captureConvId && getConversationIdFromUrl() === captureConvId) {
        captureCompleted = !cancelFullConversationCapture;
        if (captureCompleted && activeFullScanOrderSet && activeFullScanOrderSet.size > 0) {
          questions = reindexQuestions(questions.filter((q) => activeFullScanOrderSet.has(getQuestionOrderKey(q))));
        }
        const msg = cancelFullConversationCapture
          ? `采集已取消：已记录 ${questions.length} 个问题`
          : `已采集全部 ${questions.length} 个问题`;
        captureStatusMessage = "";
        await writeQuestionCache(currentConversationId, { replace: captureCompleted });
        if (!silent) showToast(msg);
      }
    } finally {
      if (isAuto) {
        window.removeEventListener("wheel", cancelOnUserInput, true);
        window.removeEventListener("touchstart", cancelOnUserInput, true);
      }
      if (currentConversationId === captureConvId && !capturePreemptedByLocate && !isLocatingQuestion) {
        await scrollAndSettle(container, originalScrollTop, captureConvId, { quietMs: 18, mutationQuietMs: 8, maxMs: 180 });
        scanLoadedUserQuestions({ render: false, persist: true, silent: true });
      }
      isCapturingFullConversation = false;
      cancelFullConversationCapture = false;
      capturePreemptedByLocate = false;
      activeFullScanOrder = null;
      activeFullScanOrderSet = null;
      renderDirectory();
      updateActiveDot();
    }
  }

  function toggleManualCapture() {
    isRealtimeCaptureEnabled = !isRealtimeCaptureEnabled;
    if (isRealtimeCaptureEnabled) {
      findChatScrollContainer({ force: true });
      captureCompleted = false;
      scanLoadedUserQuestionsAndMerge();
      showToast("已开启实时采集，浏览时会自动记录问题位置。");
    } else {
      writeQuestionCache(currentConversationId);
      showToast("已暂停实时采集");
    }
    refreshCaptureStatus(true);
  }

  function createScanPrompt(directoryCount) {
    const wrapper = createEl("div", "cqr-scan-bar");
    const statusText = isCapturingFullConversation
      ? `采集中 ${questions.length}`
      : directoryCount === 0 && exitedConversationGuard
        ? "切换对话中..."
        : `${directoryCount} 个问题` + (isRealtimeCaptureEnabled ? "" : " · 已暂停");
    const actions = createEl("div", "cqr-scan-bar-actions");
    actions.append(
      createEl("button", "cqr-scan-button cqr-scan-chip", isCapturingFullConversation ? "取消" : "深度采集", { onClick: captureFullConversation }),
      createEl("button", "cqr-scan-button cqr-scan-chip", isRealtimeCaptureEnabled ? "暂停" : "继续", { onClick: toggleManualCapture })
    );
    wrapper.append(createEl("span", "cqr-scan-bar-count", statusText), actions);
    return wrapper;
  }

  function renderDirectory(keepSearchFocus = false) {
    if (!directory) return;
    directory.textContent = "";

    const tabs = createEl("div", "cqr-tabs");
    const directoryTab = createEl("button", "cqr-tab", "目录", { "aria-selected": activeTab === "directory", onClick: () => { activeTab = "directory"; renderDirectory(); updateActiveDot(); } });
    const exportTab = createEl("button", "cqr-tab", "导出", { "aria-selected": activeTab === "export", onClick: () => { activeTab = "export"; renderDirectory(); } });
    tabs.append(directoryTab, exportTab);
    directory.append(tabs);

    if (activeTab === "export") {
      renderExportPanel();
      ensureDirectoryResizeHandles();
      return;
    }

    const search = createEl("input", "cqr-directory-search", null, { type: "search", placeholder: "搜索问题..." });
    search.value = searchQuery;
    search.addEventListener("input", () => { searchQuery = search.value.trim(); renderDirectory(true); updateActiveDot(); });

    const dirQuestions = getDirectoryQuestions();
    const queryLower = searchQuery.toLowerCase();
    const list = createEl("div", "cqr-directory-list");
    const frag = document.createDocumentFragment();
    let visibleIndex = 0;

    for (const question of dirQuestions) {
      if (queryLower && !String(question.text || "").toLowerCase().includes(queryLower)) continue;

      const item = createEl("button", "cqr-directory-item");
      item.classList.toggle("is-unloaded", !question.loaded);
      item.classList.toggle("is-stale", !isQuestionNavigable(question));
      item.classList.toggle("is-active", question.id === activeQuestionId);
      item.setAttribute("aria-current", question.id === activeQuestionId ? "true" : "false");
      Object.assign(item.dataset, {
        questionId: question.id,
        questionIndex: String(question.index),
        hash: question.hash || hashQuestionText(question.text),
        exactHash: question.exactHash || hashFullQuestionText(question.text)
      });
      if (Number.isFinite(question.turnNumber)) item.dataset.turnNumber = String(question.turnNumber);

      const titleRow = createEl("span", "cqr-directory-title-row");
      const statusText = getQuestionStatusText(question);
      titleRow.append(createEl("span", "cqr-directory-text", question.shortText || question.text || `Question ${visibleIndex + 1}`));
      if (statusText) titleRow.append(createEl("span", "cqr-directory-status", statusText));

      item.append(createEl("span", "cqr-directory-number", String(visibleIndex + 1)), titleRow);
      item.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const trigger = event.currentTarget;
        const latest = findLatestQuestionForElement(trigger, question);
        toggleDirectory(false);
        locateQuestion(latest);
      });
      frag.append(item);
      visibleIndex += 1;
    }

    list.append(frag);
    directory.append(createScanPrompt(dirQuestions.length), search, list);
    ensureDirectoryResizeHandles();
    if (keepSearchFocus) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
  }

  function getQuestionExportStatusText(exportQuestions) {
    if (lastOfficialNavigationSync.readableCount > 0) return `问题索引：已识别 ${exportQuestions.length} 个问题，已同步官方导航 ${lastOfficialNavigationSync.readableCount} 条。`;
    if (lastOfficialNavigationSync.candidateCount > 0) return `问题索引：已识别 ${exportQuestions.length} 个问题；官方导航未暴露可导出文本。`;
    return `问题索引：已识别 ${exportQuestions.length} 个问题，可导出全部已记录问题。`;
  }

  function renderExportPanel() {
    if (!directory) return;
    const exportQuestions = getExportQuestions();
    const messages = getLoadedMessages();
    syncQuestionExportSelection(exportQuestions);
    syncExportSelection(messages);

    const isQ = exportMode === "questions";
    const panel = createEl("div", "cqr-export-panel");
    const modeSwitcher = createEl("div", "cqr-export-mode");
    [["questions", "问题"], ["messages", "对话"]].forEach(([mode, label]) => {
      modeSwitcher.append(createEl("button", "cqr-export-mode-button", label, { "aria-selected": exportMode === mode, onClick: () => { exportMode = mode; renderDirectory(); } }));
    });

    const status = createEl("div", "cqr-export-status");
    status.append(
      createEl("span", "cqr-export-status-text", isQ ? getQuestionExportStatusText(exportQuestions) : `对话消息：当前已加载 ${messages.length} 条消息，PDF 和图片只导出已加载内容。`),
      createEl("button", "cqr-export-mini-button cqr-export-scan-button", isCapturingFullConversation ? "取消深度采集" : "深度采集", { onClick: captureFullConversation })
    );

    const actions = createEl("div", "cqr-export-actions");
    actions.append(
      createEl("button", "cqr-export-mini-button", "全选", { onClick: () => { if (isQ) selectedQuestionKeys = new Set(exportQuestions.map(getQuestionExportKey)); else selectedMessageKeys = new Set(messages.map((m) => m.key)); renderDirectory(); } }),
      createEl("button", "cqr-export-mini-button", "清空", { onClick: () => { (isQ ? selectedQuestionKeys : selectedMessageKeys).clear(); renderDirectory(); } })
    );

    const list = createEl("div", "cqr-export-list");
    const frag = document.createDocumentFragment();
    const rows = isQ
      ? exportQuestions.map((q, i) => ({ key: getQuestionExportKey(q), role: `问题 ${i + 1}`, text: q.text }))
      : messages.map((m) => ({ key: m.key, role: `${roleHeading(m.role)} ${m.index + 1}`, text: m.text }));

    for (const row of rows) {
      const label = createEl("label", "cqr-export-choice");
      const cb = createEl("input", null, null, { type: "checkbox" });
      cb.checked = (isQ ? selectedQuestionKeys : selectedMessageKeys).has(row.key);
      cb.addEventListener("change", () => {
        const targetSet = isQ ? selectedQuestionKeys : selectedMessageKeys;
        if (cb.checked) targetSet.add(row.key);
        else targetSet.delete(row.key);
      });
      label.append(cb, createEl("span", "cqr-export-role", row.role), createEl("span", "cqr-export-text", row.text));
      frag.append(label);
    }
    list.append(frag);

    const grid = createEl("div", "cqr-export-button-grid");
    [
      ["复制 Markdown", copyMarkdown, ""],
      ["导出 Markdown", downloadMarkdown, ""],
      ["导出 PDF", handleExportPdf, isQ ? "导出已选问题清单为 PDF。" : "导出已选对话为 PDF。"],
      ["导出图片", handleExportImage, isQ ? "导出已选问题清单为图片。" : "导出已选对话为图片。"]
    ].forEach(([label, onClick, title]) => {
      grid.append(createEl("button", "cqr-export-button", label, title ? { title, onClick } : { onClick }));
    });

    panel.append(modeSwitcher, status, actions, list, grid, createReportIssueEntry());
    directory.append(panel);
  }

  function checkRouteChangeNow() {
    if (location.href === lastLocationHref) return false;
    lastLocationHref = location.href;
    const nextConvId = getConversationIdFromUrl();
    if (currentConversationId && nextConvId === currentConversationId && !isUnsavedConversationUrl()) {
      return false;
    }
    loadQuestionCacheForCurrentConversation();
    return true;
  }

  function boot() {
    ensureRail();
    loadQuestionCacheForCurrentConversation();
    window.initFormulaCopy?.();

    observer = new MutationObserver((mutations) => {
      if (checkRouteChangeNow()) return;
      const hasExternal = mutations.some((m) => {
        const target = m.target instanceof Element ? m.target : m.target?.parentElement;
        if (target?.closest?.(`#${APP_ID}`)) return false;
        if (m.addedNodes.length === 0 && m.removedNodes.length === 0) return true;
        for (const n of m.addedNodes) {
          const el = n instanceof Element ? n : n?.parentElement;
          if (!el?.closest?.(`#${APP_ID}`)) return true;
        }
        for (const n of m.removedNodes) {
          const el = n instanceof Element ? n : n?.parentElement;
          if (!el?.closest?.(`#${APP_ID}`)) return true;
        }
        return false;
      });
      if (hasExternal && !isCapturingFullConversation && !isLocatingQuestion) {
        // Fast 45ms response while awaiting fresh conversation mount or settling right after a switch
        const fastWindow = questions.length === 0 || exitedConversationGuard || (Date.now() - conversationSwitchedAt < 2500);
        scheduleQuestionScan(fastWindow ? 45 : 320);
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "data-message-author-role", "data-turn", "data-testid", "data-user-message-bubble",
        "data-chatgpt-search-unit-key", "data-content-search-unit-key", "data-chatgpt-search-message-ids"
      ]
    });

    // 0ms instant SPA route hooks (Navigation API + popstate + sidebar link click pre-guard)
    if (window.navigation?.addEventListener) {
      window.navigation.addEventListener("navigate", () => {
        if (currentConversationId) captureExitedConversationGuard(currentConversationId);
      });
      window.navigation.addEventListener("currententrychange", checkRouteChangeNow);
      window.navigation.addEventListener("navigatesuccess", checkRouteChangeNow);
    }
    window.addEventListener("popstate", checkRouteChangeNow);
    document.addEventListener("click", (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest?.('a[href*="/c/"]') : null;
      if (!link) return;
      if (currentConversationId) captureExitedConversationGuard(currentConversationId);
      window.setTimeout(checkRouteChangeNow, 0);
      window.setTimeout(checkRouteChangeNow, 50);
    }, true);

    window.addEventListener("scroll", scheduleScrollWork, { passive: true, capture: true });
    window.addEventListener("resize", updateActiveDot);

    window.__CQR_TEST_HOOK__ = {
      getAnswerOverviewForQuestionId(questionId) {
        const q = questions.find((item) => item.id === questionId);
        if (!q) return "";
        return getAnswerOverviewForQuestion(q, buildAnswerPairIndex(getQuestionAnswerPairs()));
      }
    };

    urlTimer = window.setInterval(checkRouteChangeNow, 400);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
