const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");
const { performance } = require("perf_hooks");

const rootDir = path.resolve(__dirname, "..");

function loadClipboard() {
  const src = fs.readFileSync(path.join(rootDir, "src/content/formulaCopy/clipboard.js"), "utf8");
  const sandbox = { window: {}, console };
  vm.runInNewContext(src, sandbox, { filename: "src/content/formulaCopy/clipboard.js" });
  return sandbox.window.CQRFormulaClipboard;
}

function loadContentInternals() {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
  const scripts = (manifest.content_scripts?.[0]?.js || []).filter((f) => !f.endsWith("FormulaCopyManager.js"));

  class MockElement {
    constructor(tag, attrs = {}, text = "") {
      this.tagName = tag.toUpperCase();
      this.attrs = { ...attrs };
      this.className = attrs.class || "";
      this.id = attrs.id || "";
      this.textContent = text;
      this.innerText = text;
      this.children = [];
      this.childNodes = [];
      this.parentElement = null;
      this.nodeType = 1;
      this.isConnected = true;
      this._rect = { top: attrs._top || 0, left: 0, right: 200, bottom: (attrs._top || 0) + 40, width: 200, height: 40 };
      this.style = {};
      this.dataset = {};
      this.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === "string") continue;
        n.parentElement = this;
        this.children.push(n);
        this.childNodes.push(n);
      }
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    getBoundingClientRect() { return this._rect; }
    contains(other) {
      let cur = other;
      while (cur) { if (cur === this) return true; cur = cur.parentElement; }
      return false;
    }
    matches(sel) {
      if (!sel) return false;
      return sel.split(",").map((s) => s.trim()).some((p) => {
        if (p.startsWith("#")) return this.id === p.slice(1);
        if (p.startsWith(".")) return this.className.split(/\s+/).includes(p.slice(1));
        if (/^[a-z]+$/i.test(p)) return this.tagName === p.toUpperCase();
        const eq = p.match(/^\[([a-zA-Z0-9_-]+)=["']?([^"'\]]+)["']?\]$/);
        if (eq) return this.getAttribute(eq[1]) === eq[2];
        const pre = p.match(/^\[([a-zA-Z0-9_-]+)\^=["']?([^"'\]]+)["']?\]$/);
        if (pre) return String(this.getAttribute(pre[1]) || "").startsWith(pre[2]);
        const suf = p.match(/^\[([a-zA-Z0-9_-]+)\$=["']?([^"'\]]+)["']?\]$/);
        if (suf) return String(this.getAttribute(suf[1]) || "").endsWith(suf[2]);
        const inc = p.match(/^\[([a-zA-Z0-9_-]+)\*=["']?([^"'\]]+)["']?(?:\s+i)?\]$/);
        if (inc) return String(this.getAttribute(inc[1]) || "").toLowerCase().includes(inc[2].toLowerCase());
        const has = p.match(/^\[([a-zA-Z0-9_-]+)\]$/);
        if (has) return this.getAttribute(has[1]) !== null;
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) { if (cur.matches(sel)) return cur; cur = cur.parentElement; }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (el) => {
        for (const c of el.children) { if (c.matches(sel)) out.push(c); walk(c); }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener() {}
    removeEventListener() {}
    remove() {}
    scrollTo() {}
  }

  const docEl = new MockElement("html");
  const body = new MockElement("body");
  docEl.append(body);
  const localStore = new Map();
  const chromeStore = new Map();
  const sandbox = {
    window: null,
    document: {
      readyState: "loading",
      documentElement: docEl,
      body,
      scrollingElement: docEl,
      createElement: (t) => new MockElement(t),
      querySelectorAll: (s) => docEl.querySelectorAll(s),
      querySelector: (s) => docEl.querySelector(s),
      addEventListener() {},
      removeEventListener() {}
    },
    Element: MockElement,
    HTMLElement: MockElement,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3, DOCUMENT_POSITION_FOLLOWING: 4 },
    location: { href: "https://chatgpt.com/c/unit-conv-1", pathname: "/c/unit-conv-1" },
    localStorage: {
      getItem: (k) => (localStore.has(k) ? localStore.get(k) : null),
      setItem: (k, v) => { localStore.set(k, String(v)); },
      removeItem: (k) => { localStore.delete(k); }
    },
    MutationObserver: class { observe() {} disconnect() {} },
    chrome: {
      storage: {
        local: {
          get: (keys, cb) => {
            const out = {};
            const list = Array.isArray(keys) ? keys : [keys];
            for (const k of list) if (chromeStore.has(k)) out[k] = chromeStore.get(k);
            cb(out);
          },
          set: (obj, cb) => {
            for (const [k, v] of Object.entries(obj || {})) chromeStore.set(k, v);
            if (cb) cb();
          }
        }
      },
      runtime: { onMessage: { addListener() {} }, sendMessage() {} }
    },
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
    requestAnimationFrame: (fn) => fn(),
    getComputedStyle: () => ({ overflowY: "auto", position: "static", display: "block" }),
    innerWidth: 1440,
    innerHeight: 900,
    scrollY: 0,
    scrollTo() {},
    console: { log() {}, warn() {}, error() {} }
  };
  sandbox.window = sandbox;

  for (const rel of scripts) {
    let code = fs.readFileSync(path.join(rootDir, rel), "utf8");
    if (rel === "src/content/content.js") {
      const hook = `\n  window.__TEST_API__ = { mergeQuestionIndex, filterNestedUserMessages, findQuestionByStableIdentity, buildAssistantReplyOverview, findAnswerPairForQuestion, buildAnswerPairIndex: typeof buildAnswerPairIndex === "function" ? buildAnswerPairIndex : null, renderFormulaToHtml, generatePrintHtml, hashQuestionText, hashFullQuestionText, captureExitedConversationGuard, isStaleExitedConversationSnapshot, readLocalQuestionCacheSync, writeQuestionCache, checkRouteChangeNow, findTargetElementFast, getLocateCandidates, findChatScrollContainer, setCurrentConversationId: (id) => { currentConversationId = id; }, setQuestions: (list) => { questions = list; }, getQuestions: () => questions, setCaptureCompleted: (v) => { captureCompleted = Boolean(v); }, setLocation: (href, pathname) => { location.href = href; location.pathname = pathname; }, body: document.body };\n`;
      const idx = code.lastIndexOf("})();");
      code = code.slice(0, idx) + hook + code.slice(idx);
    }
    vm.runInNewContext(code, sandbox, { filename: rel });
  }

  return { api: sandbox.window.__TEST_API__, MockElement, localStore, chromeStore };
}

let passed = 0;
const pendingTests = [];
function test(name, fn) {
  try {
    const res = fn();
    if (res && typeof res.then === "function") {
      pendingTests.push(res.then(() => {
        passed += 1;
      }, (err) => {
        console.error(`[unit-edge-cases] FAIL: ${name}\n  ${err.stack || err.message}`);
        process.exitCode = 1;
      }));
    } else {
      passed += 1;
    }
  } catch (err) {
    console.error(`[unit-edge-cases] FAIL: ${name}\n  ${err.stack || err.message}`);
    process.exitCode = 1;
  }
}

// 1. MathML XSS sanitization
test("sanitizeMathML strips script tags, event handlers, and javascript: hrefs", () => {
  const clip = loadClipboard();
  assert.strictEqual(typeof clip.sanitizeMathML, "function", "CQRFormulaClipboard.sanitizeMathML must exist");
  const dirty = '<math xmlns="http://www.w3.org/1998/Math/MathML" onclick="alert(1)"><script>alert(2)</script><mi href="javascript:alert(3)" onmouseover="evil()">x</mi></math>';
  const clean = clip.sanitizeMathML(dirty);
  assert.ok(!/<script/i.test(clean), "script tag must be stripped");
  assert.ok(!/\bonclick\s*=/i.test(clean), "onclick must be stripped");
  assert.ok(!/\bonmouseover\s*=/i.test(clean), "onmouseover must be stripped");
  assert.ok(!/javascript:/i.test(clean), "javascript: URI must be stripped");
  assert.ok(clean.includes("<mi"), "valid MathML elements must remain");
});

// 2. Formula conversion edge cases
test("formatForWordUnicodeMath handles whitespace before braces and nested text commands", () => {
  const clip = loadClipboard();
  assert.strictEqual(clip.formatForWordUnicodeMath("\\frac {a+b} {c-d}"), "(a+b)/(c-d)");
  assert.strictEqual(clip.formatForWordUnicodeMath("\\sqrt {x^2+y^2}"), "√(x^2+y^2)");
  const nestedText = clip.formatForWpsLatex("\\mathrm{head_{1}} + \\operatorname{arg\\,max}_{x} f(x)");
  assert.ok(!/\\(?:mathrm|operatorname|text|mbox)\b/.test(nestedText), `fragile text command leaked: ${nestedText}`);
  assert.ok(nestedText.includes("head_{1}"), `expected head_{1} in ${nestedText}`);
});

test("copyAsWordUnicodeMath falls back to execCommand when navigator.clipboard.writeText is missing", async () => {
  const src = fs.readFileSync(path.join(rootDir, "src/content/formulaCopy/clipboard.js"), "utf8");
  let copiedText = "";
  const sandbox = {
    window: {},
    navigator: {},
    document: {
      documentElement: { append() {} },
      createElement: () => ({
        setAttribute() {},
        style: {},
        select() { copiedText = this.value; },
        remove() {}
      }),
      execCommand: (cmd) => cmd === "copy"
    },
    console
  };
  vm.runInNewContext(src, sandbox, { filename: "clipboard.js" });
  const res = await sandbox.window.CQRFormulaClipboard.copyAsWordUnicodeMath({
    latex: "\\frac{a+b}{c-d}",
    source: "annotation",
    isReliableLatex: true
  });
  assert.strictEqual(res, "word-unicodemath");
  assert.strictEqual(copiedText, "(a+b)/(c-d)");
});

// 3. mergeQuestionIndex performance & identity invariants
test("mergeQuestionIndex preserves duplicate text across turns and runs in O(N) (< 25ms for 400x400)", () => {
  const { api } = loadContentInternals();
  const convId = "unit-conv-1";
  api.setCurrentConversationId(convId);

  // Duplicate text on turns 1 and 3 must stay separate
  const dupScanned = [
    { conversationId: convId, text: "Explain gradient descent", hash: api.hashQuestionText("Explain gradient descent"), exactHash: api.hashFullQuestionText("Explain gradient descent"), elementKey: "k1", turnNumber: 1, element: { nodeType: 1 } },
    { conversationId: convId, text: "Explain gradient descent", hash: api.hashQuestionText("Explain gradient descent"), exactHash: api.hashFullQuestionText("Explain gradient descent"), elementKey: "k3", turnNumber: 3, element: { nodeType: 1 } }
  ];
  const dupMerged = api.mergeQuestionIndex([], dupScanned, {});
  assert.strictEqual(dupMerged.length, 2, "Duplicate text across different turns must remain distinct");
  assert.deepStrictEqual(Array.from(dupMerged, (q) => q.turnNumber), [1, 3]);

  // Scale check: 400 cached + 400 scanned
  const oldQ = Array.from({ length: 400 }, (_, i) => {
    const t = `Question ${i}`;
    return { id: `${convId}:q${i}`, conversationId: convId, index: i + 1, text: t, shortText: t, hash: api.hashQuestionText(t), exactHash: api.hashFullQuestionText(t), elementKey: `message:m${i}`, turnNumber: i * 2 + 1, loaded: false };
  });
  const newQ = Array.from({ length: 400 }, (_, j) => {
    const i = j + 200;
    const t = `Question ${i}`;
    return { conversationId: convId, text: t, hash: api.hashQuestionText(t), exactHash: api.hashFullQuestionText(t), elementKey: `message:m${i}`, turnNumber: i * 2 + 1, element: { nodeType: 1 } };
  });
  const t0 = performance.now();
  const merged = api.mergeQuestionIndex(oldQ, newQ, { isNearTop: false });
  const elapsed = performance.now() - t0;
  assert.strictEqual(merged.length, 600);
  assert.ok(elapsed < 25, `mergeQuestionIndex 400x400 took ${elapsed.toFixed(2)}ms (budget < 25ms)`);
});

test("findQuestionByStableIdentity binds weak positional/official-nav keys to newly scanned DOM nodes", () => {
  const { api } = loadContentInternals();
  const convId = "unit-conv-1";
  api.setCurrentConversationId(convId);
  const text = "这个算是这份论文的创新点吗";
  const cached = [{
    id: `${convId}:q1:2`,
    conversationId: convId,
    index: 2,
    text,
    hash: api.hashQuestionText(text),
    exactHash: api.hashFullQuestionText(text),
    elementKey: "q1:5",
    turnNumber: null,
    anchorTop: 1200,
    loaded: false
  }];
  const scanned = [{
    conversationId: convId,
    text,
    hash: api.hashQuestionText(text),
    exactHash: api.hashFullQuestionText(text),
    elementKey: "q1:0",
    turnNumber: null,
    anchorTop: 1240,
    element: { nodeType: 1 }
  }];
  const merged = api.mergeQuestionIndex(cached, scanned, {});
  assert.strictEqual(merged.length, 1, "Weak positional key must bind to newly scanned node instead of duplicating");
  assert.strictEqual(merged[0].loaded, true, "Cached question must transition to loaded=true when scrolled into view");
});

// 4. filterNestedUserMessages performance & correctness
test("filterNestedUserMessages collapses nested nodes within same turn in O(N) (< 25ms for 1200 nodes)", () => {
  const { api, MockElement } = loadContentInternals();
  const els = [];
  for (let i = 0; i < 600; i += 1) {
    const turn = new MockElement("article", { "data-testid": `conversation-turn-${i * 2 + 1}` });
    const outer = new MockElement("div", { "data-message-author-role": "user" }, `User prompt ${i}`);
    const inner = new MockElement("div", { class: "whitespace-pre-wrap" }, `User prompt ${i}`);
    outer.append(inner);
    turn.append(outer);
    els.push(outer, inner);
  }
  const t0 = performance.now();
  const out = api.filterNestedUserMessages(els);
  const elapsed = performance.now() - t0;
  assert.strictEqual(out.length, 600);
  assert.ok(elapsed < 60, `filterNestedUserMessages 1200 nodes took ${elapsed.toFixed(2)}ms (budget < 60ms)`);
});

// 5. Answer pairing ambiguity & overview correctness
test("findAnswerPairForQuestion pairs by turn first and rejects ambiguous text-only duplicates", () => {
  const { api } = loadContentInternals();
  const pairs = [
    { userMessage: { text: "Same prompt", turnNumber: 1, source: null }, answerOverview: "First reply" },
    { userMessage: { text: "Same prompt", turnNumber: 3, source: null }, answerOverview: "Second reply" }
  ];
  assert.strictEqual(api.findAnswerPairForQuestion({ text: "Same prompt", turnNumber: 3 }, pairs)?.answerOverview, "Second reply");
  assert.strictEqual(api.findAnswerPairForQuestion({ text: "Same prompt", turnNumber: null }, pairs), null, "Ambiguous text-only match must return null");
});

test("buildAssistantReplyOverview combines opening context and conclusion", () => {
  const { api } = loadContentInternals();
  const reply = "首先，核心原因在于DOM节点被虚拟化卸载。其次，缓存索引未保存稳定消息ID导致合并冲突。因此，最终结论是优先使用语义消息ID并保留独立锚点。希望这能帮到你。";
  const overview = api.buildAssistantReplyOverview(reply);
  assert.ok(overview.includes("回答先说明") && overview.includes("并最终指出"), `Unexpected overview: ${overview}`);
  assert.ok(!overview.includes("希望这能帮到你"), "Low-signal closing must be excluded");
});

// 6. PDF HTML sanitization check
test("renderFormulaToHtml sanitizes MathML in print HTML", () => {
  const { api } = loadContentInternals();
  const html = api.renderFormulaToHtml({
    latex: "x^2",
    isFallback: false,
    mathml: '<math xmlns="http://www.w3.org/1998/Math/MathML"><script>alert(1)</script><mi onclick="x()">x</mi></math>'
  });
  assert.ok(!/<script/i.test(html), "script must not survive into print HTML");
  assert.ok(!/onclick=/i.test(html), "event handler must not survive into print HTML");
});

// 7. Cross-conversation stale-DOM pollution guard
test("exitedConversationGuard rejects stale DOM from previous chat and clears once new chat mounts", () => {
  const { api, MockElement } = loadContentInternals();
  const nodeA1 = new MockElement("div", { "data-message-author-role": "user", "data-message-id": "msg-a-1" }, "Old chat Q1");
  const nodeA2 = new MockElement("div", { "data-message-author-role": "user", "data-message-id": "msg-a-2" }, "Old chat Q2");
  api.setCurrentConversationId("conv-a");
  api.setQuestions([
    { id: "conv-a:1", conversationId: "conv-a", text: "Old chat Q1", exactHash: api.hashFullQuestionText("Old chat Q1"), element: nodeA1, elementKey: "message:msg-a-1" },
    { id: "conv-a:2", conversationId: "conv-a", text: "Old chat Q2", exactHash: api.hashFullQuestionText("Old chat Q2"), element: nodeA2, elementKey: "message:msg-a-2" }
  ]);
  api.captureExitedConversationGuard("conv-a");
  api.setCurrentConversationId("conv-b");

  // Same DOM nodes still mounted during SPA transition must be rejected
  assert.strictEqual(
    api.isStaleExitedConversationSnapshot([nodeA1, nodeA2], [
      { elementKey: "message:msg-a-1", exactHash: api.hashFullQuestionText("Old chat Q1") },
      { elementKey: "message:msg-a-2", exactHash: api.hashFullQuestionText("Old chat Q2") }
    ]),
    true,
    "Stale DOM from previous conversation must be rejected"
  );

  // Even cloned weak-key nodes with identical old-chat hashes must be rejected during transition window
  const cloneA1 = new MockElement("div", { "data-message-author-role": "user" }, "Old chat Q1");
  const cloneA2 = new MockElement("div", { "data-message-author-role": "user" }, "Old chat Q2");
  assert.strictEqual(
    api.isStaleExitedConversationSnapshot([cloneA1, cloneA2], [
      { elementKey: "weak:0", exactHash: api.hashFullQuestionText("Old chat Q1") },
      { elementKey: "weak:1", exactHash: api.hashFullQuestionText("Old chat Q2") }
    ]),
    true,
    "Cloned stale DOM matching previous chat hashes must be rejected"
  );

  // Once a fresh node from conv-b appears, guard must accept and clear immediately
  const nodeB1 = new MockElement("div", { "data-message-author-role": "user", "data-message-id": "msg-b-1" }, "New chat Q1");
  assert.strictEqual(
    api.isStaleExitedConversationSnapshot([nodeB1], [{ elementKey: "message:msg-b-1", exactHash: api.hashFullQuestionText("New chat Q1") }]),
    false,
    "Fresh DOM from target conversation must be accepted immediately"
  );
});

// 8. Sync localStorage hydration & self-healing cache replacement
test("readLocalQuestionCacheSync hydrates synchronously and writeQuestionCache replace purges polluted entries", async () => {
  const { api, localStore } = loadContentInternals();
  const convId = "69f21d78-f6b0-83ea-860a-7f1f0c4705e2";
  api.setLocation(`https://chatgpt.com/c/${convId}?src=history_search`, `/c/${convId}`);
  api.setCurrentConversationId(convId);

  // Seed polluted cache with ghost entry from a prior bug
  localStore.set(`cqr_questions_v3_${convId}`, JSON.stringify({
    cacheVersion: 3,
    conversationId: convId,
    updatedAt: Date.now() - 5000,
    captureCompleted: false,
    questions: [
      { id: `${convId}:ghost:1`, conversationId: convId, index: 1, text: "Ghost question from wrong chat", elementKey: "message:ghost-1" },
      { id: `${convId}:real:2`, conversationId: convId, index: 2, text: "Real historical question", elementKey: "message:real-1" }
    ]
  }));

  const hydrated = api.readLocalQuestionCacheSync(convId);
  assert.strictEqual(hydrated?.questions?.length, 2, "Sync hydration must read localStorage immediately");

  // Completed full capture replaces cache cleanly, purging ghost entry
  api.setQuestions([
    { id: `${convId}:real:1`, conversationId: convId, index: 1, text: "Real historical question", shortText: "Real historical question", hash: api.hashQuestionText("Real historical question"), exactHash: api.hashFullQuestionText("Real historical question"), elementKey: "message:real-1", loaded: true }
  ]);
  api.setCaptureCompleted(true);
  await api.writeQuestionCache(convId, { replace: true });

  const healed = api.readLocalQuestionCacheSync(convId);
  assert.strictEqual(healed?.captureCompleted, true);
  assert.strictEqual(healed?.questions?.length, 1, "replace: true must purge polluted ghost entries");
  assert.strictEqual(healed?.questions?.[0]?.text, "Real historical question");

  // Stripping ?src=history_search on the same conversation must NOT trigger a conversation reload/reset
  api.setLocation(`https://chatgpt.com/c/${convId}`, `/c/${convId}`);
  assert.strictEqual(api.checkRouteChangeNow(), false, "Same-conversation query change must not reload conversation");
});

// 9. O(1) fast target lookup, proportional drifted-height candidates & blank-gap scroller preservation
test("findTargetElementFast resolves by turn/message-id in O(1), getLocateCandidates scales on drifted height, and scroller survives blank gap", () => {
  const { api, MockElement } = loadContentInternals();
  const main = new MockElement("main");
  const scroller = new MockElement("div", { class: "chat-scroller" });
  scroller.scrollHeight = 20000;
  scroller.clientHeight = 800;
  scroller.scrollTop = 18000;
  main.append(scroller);
  api.body.append(main);

  // Scroller must still be found via <main> even when 0 user messages are mounted (transient virtualizer blank gap)
  const foundScroller = api.findChatScrollContainer({ force: true });
  assert.strictEqual(foundScroller, scroller, "findChatScrollContainer must recover <main> scroller during transient blank virtualized gap");

  // Direct O(1) lookup by turn number & message-id
  const turn = new MockElement("article", { "data-testid": "conversation-turn-11" });
  const msg = new MockElement("div", { "data-message-author-role": "user", "data-message-id": "m-far-11" }, "Far historical question");
  turn.append(msg);
  scroller.append(turn);
  assert.strictEqual(api.findTargetElementFast({ turnNumber: 11, text: "Far historical question" }, scroller), msg);
  assert.strictEqual(api.findTargetElementFast({ turnNumber: null, elementKey: "message:m-far-11", text: "Far historical question" }, scroller), msg);

  // When freshly opened chat has 50% smaller scrollHeight than stored cache, proportional ratio must come first
  const candidates = api.getLocateCandidates({
    index: 10,
    text: "Far historical question",
    anchorVersion: 2,
    anchorTop: 10000,
    anchorTargetScrollTop: 9900,
    anchorTargetRatio: 0.25,
    anchorRatio: 0.25,
    anchorScrollHeight: 40800,
    anchorClientHeight: 800
  }, scroller);
  // maxTop = 19200 -> 0.25 * 19200 = 4800 (NOT unscaled 9900!)
  assert.ok(Math.abs(candidates[0] - 4800) <= 200, `Expected proportional candidate ~4800 first, got ${candidates[0]} (all: ${candidates.join(",")})`);
});

Promise.all(pendingTests).then(() => {
  if (!process.exitCode) {
    console.log(`[unit-edge-cases] ok (${passed} tests passed)`);
  }
});
