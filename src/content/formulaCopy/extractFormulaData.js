(function () {
  const FORMULA_COPY_DEBUG = false;
  const FORMULA_SELECTOR = ".katex-display, .katex, .katex-mathml, math, annotation[encoding='application/x-tex']";
  const RELIABLE_SOURCES = new Set(["annotation", "parent-annotation", "data-math", "selection-latex"]);
  const DELIMITER_PATTERNS = [
    { pattern: /\\\[\s*([\s\S]+?)\s*\\\]/, display: true },
    { pattern: /\\\(\s*([\s\S]+?)\s*\\\)/, display: false },
    { pattern: /\$\$\s*([\s\S]+?)\s*\$\$/, display: true },
    { pattern: /\$\s*([\s\S]+?)\s*\$/, display: false }
  ];
  const LATEX_CMD_RE = /\\\s*(cos|sin|tan|theta|alpha|beta|gamma|frac|sqrt|begin|end|sum|int|pm|cdot|left|right|mid|operatorname)\b/;
  const ANY_LATEX_CMD_RE = /\\\s*[a-zA-Z]+/;

  function findFormulaElement(target) {
    if (!(target instanceof Element)) return null;

    const katex = target.closest(".katex-display") || target.closest(".katex");
    if (katex instanceof HTMLElement) return katex;

    const math = target.closest("math");
    if (math instanceof Element) return math;

    return null;
  }

  function isDisplayFormula(formulaElement) {
    if (!formulaElement) return false;
    if (formulaElement.matches(".katex-display") || formulaElement.closest(".katex-display")) return true;

    const math = formulaElement.matches("math") ? formulaElement : formulaElement.querySelector("math");
    if (math?.getAttribute("display") === "block") return true;

    const display = window.getComputedStyle(formulaElement).display;
    return display === "block" || display === "flex";
  }

  function isProbablyLatex(text) {
    const value = String(text || "");
    return LATEX_CMD_RE.test(value)
      || ANY_LATEX_CMD_RE.test(value)
      || (/[\^_]/.test(value) && /[{}]/.test(value))
      || /\\begin\{[^}]+\}/.test(value);
  }

  function annotationIn(element) {
    return element?.querySelector?.("annotation[encoding='application/x-tex']") || null;
  }

  function isReliableLatexSource(source, latex) {
    if (RELIABLE_SOURCES.has(source)) return true;
    return source === "aria-label" && isProbablyLatex(latex);
  }

  function extractLatexFromFormulaElement(formulaElement) {
    if (!formulaElement) return null;

    const annotation = annotationIn(formulaElement);
    if (annotation?.textContent?.trim()) {
      return { latex: annotation.textContent.trim(), source: "annotation", isFallback: false, isReliableLatex: true };
    }

    const parentAnnotation = annotationIn(formulaElement.closest(".katex"))
      || annotationIn(formulaElement.closest(".katex-display"));
    if (parentAnnotation?.textContent?.trim()) {
      return { latex: parentAnnotation.textContent.trim(), source: "parent-annotation", isFallback: false, isReliableLatex: true };
    }

    const dataMath = formulaElement.getAttribute("data-math")
      || formulaElement.closest("[data-math]")?.getAttribute("data-math");
    if (dataMath?.trim()) {
      return { latex: dataMath.trim(), source: "data-math", isFallback: false, isReliableLatex: true };
    }

    const ariaLabel = formulaElement.getAttribute("aria-label")
      || formulaElement.querySelector("[aria-label]")?.getAttribute("aria-label");
    if (ariaLabel?.trim()) {
      const trimmed = ariaLabel.trim();
      return { latex: trimmed, source: "aria-label", isFallback: false, isReliableLatex: isReliableLatexSource("aria-label", trimmed) };
    }

    const fallback = (formulaElement.textContent || "").trim();
    return fallback ? { latex: fallback, source: "text-fallback", isFallback: true, isReliableLatex: false } : null;
  }

  function extractLatexFromSelection() {
    const text = window.getSelection?.()?.toString?.().trim() || "";
    if (!text) return null;

    for (const item of DELIMITER_PATTERNS) {
      const match = text.match(item.pattern);
      if (match?.[1]?.trim()) {
        return { latex: match[1].trim(), mathml: "", isDisplay: item.display, source: "selection-latex", isFallback: false, isReliableLatex: true, selectorMatched: "selection" };
      }
    }

    if (isProbablyLatex(text)) {
      return { latex: text, mathml: "", isDisplay: /\n/.test(text), source: "selection-latex", isFallback: false, isReliableLatex: true, selectorMatched: "selection" };
    }

    return null;
  }

  function extractExistingMathML(formulaElement) {
    if (!formulaElement) return "";
    const math = formulaElement.querySelector(".katex-mathml math")
      || (formulaElement.matches("math") ? formulaElement : null)
      || formulaElement.querySelector("math");
    return math?.outerHTML || "";
  }

  function selectorMatched(formulaElement) {
    if (!formulaElement) return "";
    for (const sel of [".katex-display", ".katex", "math", ".katex-mathml"]) {
      if (formulaElement.matches(sel)) return sel;
    }
    return FORMULA_SELECTOR;
  }

  function extractFormulaData(formulaElement) {
    const latexData = extractLatexFromFormulaElement(formulaElement);
    return {
      latex: latexData?.latex || "",
      mathml: extractExistingMathML(formulaElement),
      isDisplay: isDisplayFormula(formulaElement),
      source: latexData?.source || "text-fallback",
      isFallback: latexData?.isFallback ?? true,
      isReliableLatex: latexData?.isReliableLatex ?? false,
      selectorMatched: selectorMatched(formulaElement)
    };
  }

  window.CQRFormulaExtract = {
    FORMULA_COPY_DEBUG,
    FORMULA_SELECTOR,
    findFormulaElement,
    getFormulaRoot: findFormulaElement,
    extractLatexSource: extractLatexFromFormulaElement,
    extractLatexFromFormulaElement,
    extractLatexFromSelection,
    extractExistingMathML,
    isDisplayFormula,
    isProbablyLatex,
    isReliableLatexSource,
    extractFormulaData
  };
})();
