const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { performance } = require("perf_hooks");

const rootDir = path.resolve(__dirname, "..");

function loadClipboard() {
  const src = fs.readFileSync(path.join(rootDir, "src/content/formulaCopy/clipboard.js"), "utf8");
  const sandbox = { window: {}, console };
  vm.runInNewContext(src, sandbox, { filename: "src/content/formulaCopy/clipboard.js" });
  return sandbox.window.CQRFormulaClipboard;
}

function loadContentInternals() {
  // Load content.js + any modular helpers into a minimal DOM-like VM to benchmark pure & DOM-scanning internals.
  const files = [
    "src/shared/storage.js",
    "src/content/formulaCopy/extractFormulaData.js",
    "src/content/formulaCopy/clipboard.js",
    "src/content/content.js"
  ].filter((rel) => fs.existsSync(path.join(rootDir, rel)));

  // Also check if modular content scripts exist in manifest.json
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
  const contentScripts = (manifest.content_scripts?.[0]?.js || []).filter((f) => !f.endsWith("FormulaCopyManager.js"));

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
      this._rect = { top: attrs._top || 0, left: attrs._left || 0, right: (attrs._left || 0) + 200, bottom: (attrs._top || 0) + 40, width: 200, height: 40 };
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
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      if (!sel) return false;
      const parts = sel.split(",").map((s) => s.trim());
      return parts.some((p) => {
        if (p.startsWith("#")) return this.id === p.slice(1);
        if (p.startsWith(".")) return this.className.split(/\s+/).includes(p.slice(1));
        if (p === "article" || p === "button" || p === "div" || p === "p" || p === "span" || p === "a") return this.tagName === p.toUpperCase();
        const attrEq = p.match(/^\[([a-zA-Z0-9_-]+)=["']?([^"'\]]+)["']?\]$/);
        if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
        const attrPrefix = p.match(/^\[([a-zA-Z0-9_-]+)\^=["']?([^"'\]]+)["']?\]$/);
        if (attrPrefix) return String(this.getAttribute(attrPrefix[1]) || "").startsWith(attrPrefix[2]);
        const attrSuffix = p.match(/^\[([a-zA-Z0-9_-]+)\$=["']?([^"'\]]+)["']?\]$/);
        if (attrSuffix) return String(this.getAttribute(attrSuffix[1]) || "").endsWith(attrSuffix[2]);
        const attrContains = p.match(/^\[([a-zA-Z0-9_-]+)\*=["']?([^"'\]]+)["']?(?:\s+i)?\]$/);
        if (attrContains) return String(this.getAttribute(attrContains[1]) || "").toLowerCase().includes(attrContains[2].toLowerCase());
        const attrExists = p.match(/^\[([a-zA-Z0-9_-]+)\]$/);
        if (attrExists) return this.getAttribute(attrExists[1]) !== null;
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (el) => {
        for (const c of el.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    addEventListener() {}
    removeEventListener() {}
    remove() {}
    cloneNode() {
      const copy = new MockElement(this.tagName, this.attrs, this.textContent);
      for (const c of this.children) copy.append(c.cloneNode(true));
      return copy;
    }
    scrollTo() {}
  }

  const docEl = new MockElement("html");
  const body = new MockElement("body");
  docEl.append(body);
  const document = {
    readyState: "loading",
    documentElement: docEl,
    body,
    scrollingElement: docEl,
    createElement: (t) => new MockElement(t),
    querySelectorAll: (s) => docEl.querySelectorAll(s),
    querySelector: (s) => docEl.querySelector(s),
    addEventListener() {},
    removeEventListener() {}
  };

  const sandbox = {
    window: null,
    document,
    Element: MockElement,
    HTMLElement: MockElement,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3, DOCUMENT_POSITION_FOLLOWING: 4 },
    location: { href: "https://chatgpt.com/c/bench-conv-1", pathname: "/c/bench-conv-1" },
    localStorage: { getItem: () => null, setItem() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    chrome: { storage: { local: { get: (_, cb) => cb({}), set: (_, cb) => cb && cb() } }, runtime: { onMessage: { addListener() {} }, sendMessage() {} } },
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

  // Expose internal functions from content.js via a non-invasive suffix before IIFE close
  for (const rel of contentScripts) {
    let code = fs.readFileSync(path.join(rootDir, rel), "utf8");
    if (rel === "src/content/content.js") {
      const hook = `\n  window.__BENCH_API__ = { mergeQuestionIndex, filterNestedUserMessages, dedupeUserMessages, buildAssistantReplyOverview, findAnswerPairForQuestion, buildAnswerPairIndex: typeof buildAnswerPairIndex === "function" ? buildAnswerPairIndex : null, getAnswerOverviewForQuestion, hashQuestionText, hashFullQuestionText, setCurrentConversationId: (id) => { currentConversationId = id; } };\n`;
      const idx = code.lastIndexOf("})();");
      code = code.slice(0, idx) + hook + code.slice(idx);
    }
    vm.runInNewContext(code, sandbox, { filename: rel });
  }

  return { api: sandbox.window.__BENCH_API__, MockElement, sandbox };
}

function loadFormulaManagerPerf() {
  const extractSrc = fs.readFileSync(path.join(rootDir, "src/content/formulaCopy/extractFormulaData.js"), "utf8");
  const clipSrc = fs.readFileSync(path.join(rootDir, "src/content/formulaCopy/clipboard.js"), "utf8");
  const mgrSrc = fs.readFileSync(path.join(rootDir, "src/content/formulaCopy/FormulaCopyManager.js"), "utf8");

  let reflowCount = 0;
  let logCount = 0;
  const listeners = {};

  class El {
    constructor(tag, cls = "") {
      this.tagName = tag;
      this.className = cls;
      this.hidden = false;
      this.style = {};
      this.children = [];
      this.parent = null;
      this.classList = {
        _set: new Set(cls ? cls.split(" ") : []),
        add(c) { this._set.add(c); },
        remove(c) { this._set.delete(c); },
        toggle(c, f) { if (f) this._set.add(c); else this._set.delete(c); }
      };
    }
    get offsetWidth() { reflowCount++; return 120; }
    get offsetHeight() { reflowCount++; return 36; }
    getBoundingClientRect() { reflowCount++; return { top: 200, left: 300, right: 420, bottom: 240, width: 120, height: 40 }; }
    append(...nodes) { nodes.forEach((n) => { n.parent = this; this.children.push(n); }); }
    addEventListener() {}
    contains(n) { return n === this || this.children.includes(n); }
    matches(s) { return s.includes(".katex") && this.className.includes("katex"); }
    closest(s) {
      let c = this;
      while (c) {
        if (c.matches(s)) return c;
        c = c.parent;
      }
      return null;
    }
    querySelector(s) {
      if (s.includes("annotation")) return { textContent: "\\frac{a+b}{c-d}" };
      return null;
    }
    getAttribute() { return null; }
  }

  const katexEl = new El("span", "katex");
  const innerEl = new El("span", "mord");
  katexEl.append(innerEl);

  const body = new El("body");
  const sandbox = {
    window: null,
    Element: El,
    HTMLElement: El,
    document: {
      readyState: "complete",
      body,
      documentElement: body,
      createElement: (t) => new El(t),
      elementFromPoint: () => { reflowCount++; return innerEl; },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
    },
    innerWidth: 1440,
    innerHeight: 900,
    setTimeout: () => 1,
    clearTimeout() {},
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (fn) => fn(),
    getComputedStyle: () => ({ display: "inline" }),
    console: { log() { logCount++; }, warn() {}, error() {} }
  };
  sandbox.window = sandbox;

  vm.runInNewContext(extractSrc, sandbox, { filename: "extractFormulaData.js" });
  vm.runInNewContext(clipSrc, sandbox, { filename: "clipboard.js" });
  vm.runInNewContext(mgrSrc, sandbox, { filename: "FormulaCopyManager.js" });

  const t0 = performance.now();
  const moveHandlers = listeners.pointermove || [];
  for (let i = 0; i < 500; i += 1) {
    for (const h of moveHandlers) {
      h({ clientX: 350 + (i % 5), clientY: 220, target: innerEl });
    }
  }
  const ms = performance.now() - t0;
  return { ms, reflowCount, logCount };
}

function runBenchmarks() {
  const results = {};

  // 1. mergeQuestionIndex (O(N^3) vs O(N))
  {
    const { api } = loadContentInternals();
    const convId = "bench-conv-1";
    api.setCurrentConversationId(convId);

    const N = 400;
    const oldQuestions = Array.from({ length: N }, (_, i) => ({
      id: `${convId}:q${i}:${i + 1}`,
      conversationId: convId,
      index: i + 1,
      text: `How does algorithm variant ${i} converge under stochastic gradient descent with step size ${i + 1}?`,
      shortText: `How does algorithm variant ${i} converge...`,
      hash: api.hashQuestionText(`How does algorithm variant ${i} converge under stochastic gradient descent with step size ${i + 1}?`),
      exactHash: api.hashFullQuestionText(`How does algorithm variant ${i} converge under stochastic gradient descent with step size ${i + 1}?`),
      element: null,
      elementKey: `message:msg-${i}`,
      turnNumber: i * 2 + 1,
      loaded: false,
      firstSeenAt: 1000,
      lastSeenAt: 1000
    }));

    // Simulate incremental scan: 200 overlapping + 200 brand-new questions
    const newlyScanned = [];
    for (let i = 200; i < 600; i += 1) {
      const text = `How does algorithm variant ${i} converge under stochastic gradient descent with step size ${i + 1}?`;
      newlyScanned.push({
        conversationId: convId,
        text,
        hash: api.hashQuestionText(text),
        exactHash: api.hashFullQuestionText(text),
        element: { nodeType: 1 },
        elementKey: `message:msg-${i}`,
        turnNumber: i * 2 + 1,
        anchorTop: i * 500,
        anchorVersion: 2
      });
    }

    const t0 = performance.now();
    const merged = api.mergeQuestionIndex(oldQuestions, newlyScanned, { isNearTop: false });
    const ms = performance.now() - t0;
    results.mergeQuestionIndex_400x400 = { ms: Number(ms.toFixed(2)), count: merged.length };
  }

  // 2. filterNestedUserMessages (O(N^2) vs O(N))
  {
    const { api, MockElement } = loadContentInternals();
    const N = 600;
    const elements = [];
    for (let i = 0; i < N; i += 1) {
      const turn = new MockElement("article", { "data-testid": `conversation-turn-${i * 2 + 1}` });
      const outer = new MockElement("div", { "data-message-author-role": "user", _top: i * 100 }, `Question text ${i} about neural network backpropagation`);
      const inner = new MockElement("div", { class: "whitespace-pre-wrap", _top: i * 100 }, `Question text ${i} about neural network backpropagation`);
      outer.append(inner);
      turn.append(outer);
      elements.push(outer, inner);
    }

    const t0 = performance.now();
    const filtered = api.filterNestedUserMessages(elements);
    const ms = performance.now() - t0;
    results.filterNestedUserMessages_1200nodes = { ms: Number(ms.toFixed(2)), count: filtered.length };
  }

  // 3. Directory answer pairing + overview (300 Q&As x 5 repeated renders)
  {
    const { api } = loadContentInternals();
    const N = 300;
    const questions = [];
    const pairs = [];
    for (let i = 0; i < N; i += 1) {
      const qText = `Explain theorem ${i} in convex optimization and its dual formulation`;
      const ansText = `首先，这个问题涉及凸优化中的对偶性理论（第 ${i} 条）。我们需要先定义拉格朗日函数并验证 Slater 条件。具体来说，当原问题是凸的且存在严格可行点时，强对偶成立。因此最终结论是原问题与对偶问题具有相同的最优值 ${i * 3.14}，且可以通过 KKT 条件求得全局最优解。希望这能帮到你。`;
      questions.push({
        id: `c:q:${i}`,
        index: i + 1,
        text: qText,
        hash: api.hashQuestionText(qText),
        exactHash: api.hashFullQuestionText(qText),
        turnNumber: i * 2 + 1,
        loaded: true
      });
      pairs.push({
        userMessage: { text: qText, turnNumber: i * 2 + 1, source: null },
        assistantMessages: [{ text: ansText }],
        answerText: ansText,
        answerOverview: ""
      });
    }

    const t0 = performance.now();
    let checksum = 0;
    for (let render = 0; render < 5; render += 1) {
      for (let i = 0; i < N; i += 1) {
        pairs[i].answerOverview = api.buildAssistantReplyOverview(pairs[i].answerText);
      }
      const pairIndex = api.buildAnswerPairIndex ? api.buildAnswerPairIndex(pairs) : pairs;
      for (let i = 0; i < N; i += 1) {
        const ov = api.getAnswerOverviewForQuestion(questions[i], pairIndex);
        checksum += ov.length;
      }
    }
    const ms = performance.now() - t0;
    results.directoryOverviewAndPairing_300x5 = { ms: Number(ms.toFixed(2)), checksum };
  }

  // 4. Formula conversions (20 official formulas x 200 iterations = 4,000 conversions each)
  {
    const clipboard = loadClipboard();
    const acceptance = JSON.parse(fs.readFileSync(path.join(rootDir, "docs/STAGE0_ACCEPTANCE.json"), "utf8"));
    const formulas = acceptance.formulaCases.map((c) => c.latex);

    const t0 = performance.now();
    let len = 0;
    for (let iter = 0; iter < 200; iter += 1) {
      for (const latex of formulas) {
        len += clipboard.formatForWordUnicodeMath(latex).length;
        len += clipboard.formatForWpsLatex(latex).length;
      }
    }
    const ms = performance.now() - t0;
    results.formulaConvert_8000ops = { ms: Number(ms.toFixed(2)), len };
  }

  // 5. FormulaCopyManager pointermove storm (500 moves on same formula)
  {
    const perf = loadFormulaManagerPerf();
    results.formulaPointerMove_500events = {
      ms: Number(perf.ms.toFixed(2)),
      reflows: perf.reflowCount,
      consoleLogs: perf.logCount
    };
  }

  console.log(JSON.stringify(results, null, 2));
}

runBenchmarks();
