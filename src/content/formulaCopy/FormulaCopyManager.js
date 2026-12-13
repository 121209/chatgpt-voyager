(function () {
  const FORMULA_COPY_DEBUG = false;
  const RESULT_MESSAGES = {
    "word-unicodemath": "已复制 Word UnicodeMath。请在 Word 中按 Alt+= 后粘贴，必要时按空格或转换为 Professional。",
    "word-unicodemath-unreliable": "未识别到可靠 LaTeX 源码，无法生成 Word UnicodeMath。",
    "latex-fallback": "未检测到 MathML，已复制 LaTeX。"
  };

  let toolbar = null;
  let menu = null;
  let activeRoot = null;
  let activeFormula = null;
  let hideTimer = null;
  let pendingPoint = null;
  let moveRafId = 0;
  let initialized = false;

  function showToast(message, isError = false) {
    const toast = document.createElement("div");
    toast.className = `cfc-toast${isError ? " is-error" : ""}`;
    toast.textContent = message;
    document.documentElement.append(toast);
    window.setTimeout(() => toast.remove(), 2600);
  }

  function looksLikeFormulaSelection(text) {
    return /\\\s*[a-zA-Z]+|[=+\-*/^_{}×÷±≤≥≈]|[A-Za-z]\s*[=+\-*/^_{}×÷]|θ|λ|π|∫|√|Σ|Δ|α|β|γ|cos|sin|tan/.test(String(text || ""));
  }

  function ensureUi() {
    if (toolbar && menu) return;

    toolbar = document.createElement("div");
    toolbar.id = "cqr-formula-copy-toolbar";
    toolbar.className = "cfc-toolbar";
    toolbar.hidden = true;

    const copyButton = document.createElement("button");
    copyButton.type = "button";
    copyButton.className = "cfc-copy-button";
    copyButton.textContent = "复制公式";
    copyButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!menu) return;
      const shouldOpen = menu.hidden;
      menu.hidden = !shouldOpen;
      menu.classList.toggle("is-visible", shouldOpen);
    });

    menu = document.createElement("div");
    menu.className = "cfc-menu";
    menu.hidden = true;

    const clip = window.CQRFormulaClipboard;
    [
      ["Word UnicodeMath 推荐", (f) => clip.copyAsWordUnicodeMath(f), "已复制 Word UnicodeMath。"],
      ["WPS LaTeX", (f) => clip.copyAsWpsLatex(f), "已复制 WPS LaTeX。"],
      ["Markdown LaTeX", (f) => clip.copyAsMarkdownLatex(f), "已复制 Markdown LaTeX。"]
    ].forEach(([label, action, successMessage]) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "cfc-menu-item";
      item.textContent = label;
      item.addEventListener("click", (event) => copyWithFeedback(event, action, successMessage));
      menu.append(item);
    });

    toolbar.append(copyButton, menu);
    toolbar.addEventListener("mouseenter", cancelHide);
    toolbar.addEventListener("mouseleave", scheduleHide);
    toolbar.addEventListener("mousedown", (event) => event.preventDefault());
    (document.body || document.documentElement).append(toolbar);
  }

  function cancelHide() {
    window.clearTimeout(hideTimer);
  }

  function scheduleHide() {
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(hideToolbar, 300);
  }

  function hideToolbar() {
    activeRoot?.classList?.remove?.("cfc-formula-active");
    activeRoot = null;
    activeFormula = null;

    if (toolbar) {
      toolbar.classList.remove("is-visible");
      toolbar.hidden = true;
    }
    if (menu) {
      menu.classList.remove("is-visible");
      menu.hidden = true;
    }
  }

  function positionToolbarFromRect(rect) {
    if (!toolbar || toolbar.hidden) return;
    const h = toolbar.offsetHeight;
    const w = toolbar.offsetWidth;
    const top = Math.min(window.innerHeight - h - 8, Math.max(8, rect.top + rect.height / 2 - h / 2));
    const left = Math.min(window.innerWidth - w - 8, Math.max(8, rect.right + 8));
    toolbar.style.top = `${Math.round(top)}px`;
    toolbar.style.left = `${Math.round(left)}px`;
  }

  function activateFormulaRoot(root) {
    if (!root) return;
    cancelHide();
    if (root === activeRoot && toolbar && !toolbar.hidden) return;

    ensureUi();
    activeRoot?.classList?.remove?.("cfc-formula-active");
    activeRoot = root;
    activeFormula = window.CQRFormulaExtract.extractFormulaData(root) || {
      latex: "", mathml: "", isDisplay: false, source: "text-fallback", isFallback: true, isReliableLatex: false, selectorMatched: ""
    };
    activeRoot.classList?.add?.("cfc-formula-active");

    toolbar.hidden = false;
    menu.hidden = true;
    menu.classList.remove("is-visible");

    const rect = root.getBoundingClientRect();
    positionToolbarFromRect(rect);
    requestAnimationFrame(() => {
      if (activeRoot !== root || !toolbar || toolbar.hidden) return;
      positionToolbarFromRect(rect);
      toolbar.classList.add("is-visible");
    });
  }

  function handlePointerMove(event) {
    if (toolbar?.contains(event.target)) return;
    if (activeRoot && activeRoot.contains?.(event.target) && toolbar && !toolbar.hidden) {
      cancelHide();
      return;
    }
    pendingPoint = { x: event.clientX, y: event.clientY, target: event.target };
    if (moveRafId) return;
    moveRafId = requestAnimationFrame(() => {
      moveRafId = 0;
      const pt = pendingPoint;
      pendingPoint = null;
      if (!pt) return;
      const hit = window.CQRFormulaExtract.findFormulaElement(pt.target)
        || window.CQRFormulaExtract.findFormulaElement(document.elementFromPoint(pt.x, pt.y));
      if (hit) activateFormulaRoot(hit);
    });
  }

  function handleMouseOver(event) {
    const root = window.CQRFormulaExtract.findFormulaElement(event.target);
    if (root) activateFormulaRoot(root);
  }

  function handleMouseOut(event) {
    if (!activeRoot) return;
    const next = event.relatedTarget;
    if (next && (activeRoot.contains?.(next) || toolbar?.contains(next))) return;
    scheduleHide();
  }

  async function copyWithFeedback(event, action, successMessage) {
    event.preventDefault();
    event.stopPropagation();
    if (!activeFormula) {
      showToast("未识别到可靠 LaTeX 源码", true);
      return;
    }

    try {
      const result = await action(activeFormula);
      const fallback = activeFormula.source === "text-fallback" ? "未识别到可靠 LaTeX 源码，已复制可见文本。" : "";
      showToast(RESULT_MESSAGES[result] || fallback || successMessage);
      hideToolbar();
    } catch (error) {
      if (FORMULA_COPY_DEBUG) console.error("Formula copy failed", error);
      showToast(error?.message === "word-unicodemath-copy-failed" ? "复制 Word UnicodeMath 失败。" : "复制公式失败", true);
    }
  }

  function repositionIfVisible() {
    if (!activeRoot || !toolbar || toolbar.hidden) return;
    if (activeRoot.isConnected === false) {
      hideToolbar();
      return;
    }
    positionToolbarFromRect(activeRoot.getBoundingClientRect());
  }

  function initFormulaCopy() {
    if (initialized) {
      window.__CQRFormulaCopyPrimaryReady = true;
      return;
    }
    if (!window.CQRFormulaExtract || !window.CQRFormulaClipboard) return;
    initialized = true;
    window.__CQRFormulaCopyPrimaryReady = true;
    ensureUi();

    document.addEventListener("pointermove", handlePointerMove, { passive: true, capture: true });
    document.addEventListener("mouseover", handleMouseOver, true);
    document.addEventListener("mouseout", handleMouseOut, true);
    window.addEventListener("scroll", repositionIfVisible, { passive: true, capture: true });
    window.addEventListener("resize", repositionIfVisible);
  }

  window.initFormulaCopy = initFormulaCopy;
  window.__CQRFormulaLooksLikeSelection = looksLikeFormulaSelection;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initFormulaCopy, { once: true });
  } else {
    initFormulaCopy();
  }
})();
