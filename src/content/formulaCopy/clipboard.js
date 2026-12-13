(function () {
  const MATHML_NS = "http://www.w3.org/1998/Math/MathML";
  const RELIABLE_SOURCES = new Set(["annotation", "parent-annotation", "data-math", "selection-latex"]);
  const DELIMITER_PAIRS = [
    [/^\\\[\s*([\s\S]*?)\s*\\\]$/, "$1"],
    [/^\\\(\s*([\s\S]*?)\s*\\\)$/, "$1"],
    [/^\$\$\s*([\s\S]*?)\s*\$\$$/, "$1"],
    [/^\$\s*([\s\S]*?)\s*\$$/, "$1"]
  ];
  const UNICODE_MAP = Object.assign(Object.create(null), {
    alpha: "α", beta: "β", gamma: "γ", Gamma: "Γ", delta: "δ", Delta: "Δ",
    epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ",
    sigma: "σ", Sigma: "Σ", omega: "ω", Omega: "Ω", phi: "φ", varphi: "φ",
    partial: "∂", nabla: "∇", in: "∈", pm: "±", times: "×", cdot: "⋅",
    leq: "≤", geq: "≥", neq: "≠", approx: "≈",
    ln: "ln", log: "log", sin: "sin", cos: "cos", tan: "tan", exp: "exp"
  });
  const INVERSE_TRIG = Object.assign(Object.create(null), { cos: "arccos", sin: "arcsin", tan: "arctan" });
  const TEXT_CMD_NAMES = ["operatorname*", "operatorname", "mathrm", "text", "mbox"];
  const ATOMIC_FRAC_RE = /^[+-]?[A-Za-zΑ-ω0-9.]+(?:[_^](?:[A-Za-z0-9]|\([^()]+\)))*$/;
  const CACHE_LIMIT = 256;
  const wordCache = new Map();
  const wpsCache = new Map();

  function cacheGet(map, key, compute) {
    const hit = map.get(key);
    if (hit !== undefined) return hit;
    const result = compute(key);
    if (map.size >= CACHE_LIMIT) map.delete(map.keys().next().value);
    map.set(key, result);
    return result;
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function stripMathDelimiters(latex) {
    const value = String(latex || "").trim();
    for (const [pattern, replacement] of DELIMITER_PAIRS) {
      if (pattern.test(value)) return value.replace(pattern, replacement).trim();
    }
    return value;
  }

  function normalizeSpacedLatexCommands(latex) {
    return String(latex || "").replace(/(?<!\\)\\[\s\u00a0]+([A-Za-z]+)/g, "\\$1");
  }

  function formatLatexForMarkdown(latex, isDisplay) {
    const body = stripMathDelimiters(latex);
    if (!body) return "";
    return isDisplay ? `\\[\n${body}\n\\]` : `\\( ${body} \\)`;
  }

  function isReliableFormulaLatex(formula) {
    if (!formula?.latex) return false;
    if (typeof formula.isReliableLatex === "boolean") return formula.isReliableLatex;
    if (RELIABLE_SOURCES.has(formula.source)) return true;
    return formula.source === "aria-label" && /\\[A-Za-z]+|[\^_{}]/.test(formula.latex);
  }

  function unicodeCommand(command) {
    return UNICODE_MAP[command] ?? `\\${command}`;
  }

  function readBraceGroup(value, start) {
    let cursor = start;
    while (cursor < value.length && (value[cursor] === " " || value[cursor] === "\t")) cursor += 1;
    if (value[cursor] !== "{") return null;
    let depth = 0;
    for (let i = cursor; i < value.length; i += 1) {
      const ch = value[i];
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) return { content: value.slice(cursor + 1, i), end: i + 1 };
      }
    }
    return null;
  }

  function replaceBraceCommand(value, command, arity, formatter) {
    const needle = `\\${command}`;
    if (!value.includes(needle)) return value;
    let output = "";
    let index = 0;

    while (index < value.length) {
      const found = value.indexOf(needle, index);
      if (found === -1) {
        output += value.slice(index);
        break;
      }

      const afterCmd = found + needle.length;
      if (/[A-Za-z]/.test(value[afterCmd] || "") && !command.endsWith("*")) {
        output += value.slice(index, afterCmd);
        index = afterCmd;
        continue;
      }

      const first = readBraceGroup(value, afterCmd);
      if (!first) {
        output += value.slice(index, afterCmd);
        index = afterCmd;
        continue;
      }

      if (arity === 1) {
        output += value.slice(index, found) + formatter(first.content);
        index = first.end;
        continue;
      }

      const second = readBraceGroup(value, first.end);
      if (!second) {
        output += value.slice(index, afterCmd);
        index = afterCmd;
        continue;
      }

      output += value.slice(index, found) + formatter(first.content, second.content);
      index = second.end;
    }

    return output;
  }

  function stripTextStyleCommands(input) {
    let value = String(input || "");
    if (!value.includes("\\")) return value;
    for (let pass = 0; pass < 3; pass += 1) {
      const prev = value;
      for (const cmd of TEXT_CMD_NAMES) {
        value = replaceBraceCommand(value, cmd, 1, (body) => body);
      }
      if (value === prev) break;
    }
    return value;
  }

  function unicodeSuperscript(body) {
    const value = formatUnicodeMathPart(body).trim();
    if (!value) return "";
    return /^[A-Za-z0-9]$/.test(value) ? `^${value}` : `^(${value})`;
  }

  function normalizeHatForUnicodeMath(input) {
    if (!input.includes("hat")) return input;
    return input
      .replace(/\\(?:widehat|hat)\s*[\{\(]\s*y_([A-Za-z0-9]+)\s*[\}\)]/g, (_, sub) => `ŷ_${sub}`)
      .replace(/\\(?:widehat|hat)\s*[\{\(]\s*y\s*[\}\)]_\{?([A-Za-z0-9]+)\}?/g, (_, sub) => `ŷ_${sub}`)
      .replace(/\\(?:widehat|hat)\s+y_([A-Za-z0-9]+)/g, (_, sub) => `ŷ_${sub}`)
      .replace(/\\(?:widehat|hat)\s+y/g, "ŷ");
  }

  function normalizeOverbarForUnicodeMath(input) {
    if (!input.includes("\\bar") && !input.includes("\\overline")) return input;
    const overbar = (text) => Array.from(String(text || "").trim()).map((c) => `${c}\u0305`).join("");
    return input
      .replace(/\\(?:bar|overline)\s*[\{\(]\s*([A-Za-z])\s*[\}\)]/g, (_, b) => overbar(b))
      .replace(/\\(?:bar|overline)\s+([A-Za-z])/g, (_, b) => overbar(b));
  }

  function groupAdjacentSumsForRadical(input) {
    const value = String(input || "").trim();
    if (!value.includes("∑_(") && !value.includes("∏_(")) return value;
    const parts = value.split(/(?=[∑∏]_\()/).filter(Boolean);
    return parts.length >= 2 && parts.every((p) => /^[∑∏]_\(/.test(p.trim()))
      ? parts.map((p) => `(${p.trim()})`).join("")
      : value;
  }

  function normalizeLooseSqrtForUnicodeMath(input) {
    const needle = "\\sqrt";
    if (!input.includes(needle)) return input;
    let output = "";
    let index = 0;

    while (index < input.length) {
      const found = input.indexOf(needle, index);
      if (found === -1) { output += input.slice(index); break; }
      output += input.slice(index, found);
      let cursor = found + needle.length;
      while (cursor < input.length && /\s/.test(input[cursor])) cursor += 1;
      if (input[cursor] === "{") { output += needle; index = cursor; continue; }

      let depth = 0;
      const start = cursor;
      while (cursor < input.length) {
        if (input.startsWith(needle, cursor) && depth === 0) break;
        const ch = input[cursor];
        if (ch === "(") depth += 1;
        else if (ch === ")") { if (depth === 0) break; depth -= 1; }
        else if (ch === "/" && depth === 0) break;
        cursor += 1;
      }
      const body = input.slice(start, cursor).trim();
      output += body ? `√(${groupAdjacentSumsForRadical(body)})` : "√";
      index = cursor;
    }
    return output;
  }

  function normalizeInverseTrigForUnicodeMath(input) {
    if (!input.includes("-1")) return input;
    return input
      .replace(/\\?(cos|sin|tan)(?![A-Za-z])\s*\^\s*(?:\{\s*-1\s*\}|\(\s*-1\s*\)|-1)/g, (_, cmd) => INVERSE_TRIG[cmd]);
  }

  function convertNormAndAbsForUnicodeMath(input) {
    if (!input.includes("\\left") && !input.includes("\\right") && !input.includes("\\|")) return input;
    return input
      .replace(/\\(?:left|right)\s*\\\|/g, "‖")
      .replace(/\\(?:left|right)\s*\|/g, "|")
      .replace(/\\\|/g, "‖")
      .replace(/\\(?:left|right)\s*/g, "");
  }

  function convertLatexSubscriptsForUnicodeMath(input) {
    let value = String(input || "");
    if (value.includes("_{")) {
      for (let pass = 0; pass < 4; pass += 1) {
        const next = value.replace(/(^|[^\\A-Za-z])([A-Za-zΑ-ω])_\{([^{}]+)\}/g, (_, prefix, base, sub) => {
          const body = formatUnicodeMathPart(sub).replace(/\s+/g, "");
          return /^[A-Za-z0-9]$/.test(body) ? `${prefix}${base}_${body}` : `${prefix}${base}_(${body})`;
        });
        if (next === value) break;
        value = next;
      }
    }
    if (!value.includes("^{")) return value;
    return value
      .replace(/\^\{\*\}/g, "^*")
      .replace(/\^\{(-?\d+)\}/g, "^($1)")
      .replace(/\^\{([A-Za-z0-9])\}/g, "^$1");
  }

  function replaceNaryCommands(input, formatter) {
    return input
      .replace(/\\(sum|prod)(?![A-Za-z])_\{([^{}]+)\}\^\{([^{}]+)\}/g, (_, op, lo, hi) => formatter(op, lo, hi))
      .replace(/\\(sum|prod)(?![A-Za-z])_\{([^{}]+)\}\^([+-]?\d+|[A-Za-z0-9*])/g, (_, op, lo, hi) => formatter(op, lo, hi))
      .replace(/\\(sum|prod)(?![A-Za-z])_\{([^{}]+)\}/g, (_, op, lo) => formatter(op, lo))
      .replace(/\\(sum|prod)(?![A-Za-z])_\(([^()]*)\)\^\(([^()]*)\)/g, (_, op, lo, hi) => formatter(op, lo, hi))
      .replace(/\\(sum|prod)(?![A-Za-z])_\(([^()]*)\)\^([+-]?\d+|[A-Za-z0-9*])/g, (_, op, lo, hi) => formatter(op, lo, hi))
      .replace(/\\(sum|prod)(?![A-Za-z])_\(([^()]*)\)/g, (_, op, lo) => formatter(op, lo));
  }

  function convertSumsForUnicodeMath(input) {
    if (!input.includes("\\sum") && !input.includes("\\prod")) return input;
    const nary = (op, lower, upper) =>
      `${op === "prod" ? "∏" : "∑"}_(${formatUnicodeMathPart(lower).replace(/\s+/g, "")})${upper ? unicodeSuperscript(upper) : ""} `;
    return replaceNaryCommands(input, nary)
      .replace(/\\(sum|prod)(?![A-Za-z])_([A-Za-z])=([^^\s\\{}()]+)\^([A-Za-z0-9])(?=[A-Za-z\\(])/g, (_, op, v, lo, hi) => nary(op, `${v}=${lo}`, hi))
      .replace(/\\(sum|prod)(?![A-Za-z])_([A-Za-z])=([^^\s\\{}()]+)\^([A-Za-z0-9]+)(?=\s|[)\/+\-*]|$)/g, (_, op, v, lo, hi) => nary(op, `${v}=${lo}`, hi));
  }

  function convertSqrtForUnicodeMath(input) {
    let value = String(input || "");
    if (!value.includes("\\sqrt")) return value;
    for (let pass = 0; pass < 4; pass += 1) {
      const next = replaceBraceCommand(value, "sqrt", 1, (body) => `√(${groupAdjacentSumsForRadical(computeWordUnicodeMath(body))})`);
      if (next === value) break;
      value = next;
    }
    return normalizeLooseSqrtForUnicodeMath(value);
  }

  function convertFractionsForUnicodeMath(input) {
    let value = String(input || "");
    if (!value.includes("\\frac")) return value;
    for (let pass = 0; pass < 4; pass += 1) {
      const next = replaceBraceCommand(value, "frac", 2, (top, bottom) => {
        const num = computeWordUnicodeMath(top);
        const den = computeWordUnicodeMath(bottom);
        return `${ATOMIC_FRAC_RE.test(num.trim()) ? num : `(${num})`}/${ATOMIC_FRAC_RE.test(den.trim()) ? den : `(${den})`}`;
      });
      if (next === value) break;
      value = next;
    }
    return value;
  }

  function formatUnicodeMathPart(text) {
    let value = convertNormAndAbsForUnicodeMath(String(text || ""));
    if (value.includes("\\")) value = value.replace(/\\([A-Za-z]+)/g, (_, cmd) => unicodeCommand(cmd));
    return value
      .replace(/_\{([A-Za-z0-9])\}/g, "_$1")
      .replace(/\^\{([A-Za-z0-9])\}/g, "^$1")
      .replace(/\^\{(-?\d+)\}/g, "^($1)")
      .replace(/\^\((-?\d+)\)/g, "^($1)")
      .replace(/\{([^{}]+)\}/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  function computeWordUnicodeMath(latex) {
    let value = stripMathDelimiters(latex).replace(/▒/g, " ");
    value = normalizeOverbarForUnicodeMath(normalizeHatForUnicodeMath(value));
    value = stripTextStyleCommands(value);
    value = normalizeInverseTrigForUnicodeMath(value);
    value = convertNormAndAbsForUnicodeMath(value);
    value = convertFractionsForUnicodeMath(value);
    value = convertSqrtForUnicodeMath(value);
    value = convertSumsForUnicodeMath(value);
    value = convertLatexSubscriptsForUnicodeMath(value);
    value = formatUnicodeMathPart(value);

    return value
      .replace(/([∑∏])_\(([^)]*)\)\s+\^/g, "$1_($2)^")
      .replace(/([A-Za-zΑ-ω])_([A-Za-z0-9])(?=(ln|log|sin|cos|tan|exp)\b)/g, "$1_$2 ")
      .replace(/(\d+\/\d+)(?=[A-Za-z(])/g, "$1 ")
      .replace(/(^|[=+\-*/(])(\d+\/\d+)\s+(?=(?:ln|log|sin|cos|tan|exp)\b|\(|[A-Za-zΑ-ω])/g, "$1($2)")
      .replace(/\)\s+(?=√)/g, ")")
      .replace(/\)(?=√|[A-Za-zΑ-ω])/g, ") ")
      .replace(/\^\(-?\d+\)(?=\(|[A-Za-zΑ-ω])/g, "$& ")
      .replace(/\((\d+\/\d+)\)\s+(?=(?:ln|log|sin|cos|tan|exp)\b)/g, "($1)")
      .replace(/\^T(?=[A-Za-zΑ-ω])/g, "^T ")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  function formatForWordUnicodeMath(latex) {
    return cacheGet(wordCache, String(latex || ""), computeWordUnicodeMath);
  }

  function computeWpsLatex(latex) {
    let value = stripTextStyleCommands(normalizeSpacedLatexCommands(stripMathDelimiters(latex)))
      .replace(/\\(?:dfrac|tfrac)(?![A-Za-z])/g, "\\frac")
      .replace(/\\det(?![A-Za-z])/g, "det")
      .replace(/\\ne(?![A-Za-z])/g, "\\neq")
      .replace(/\\(?:qquad|quad)(?![A-Za-z])/g, " ")
      .replace(/\\mid(?![A-Za-z])/g, "|")
      .replace(/\\(?:left|right)\s*/g, "")
      .replace(/\s*\n+\s*/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .trim();

    if (value.includes("\\sum") || value.includes("\\prod")) {
      const grouped = (op, lo, hi) => `\\${op}_{${String(lo || "").trim()}}${hi ? `^{${String(hi).trim()}}` : ""}`;
      value = replaceNaryCommands(value, grouped)
        .replace(
          /(\\(?:sum|prod)_\{[^{}]+\}(?:\^\{[^{}]+\})?)\s*(\\(?:sum|prod)_\{[^{}]+\}(?:\^\{[^{}]+\})?)([^=+;\n]*)/g,
          (_, outer, inner, body) => `${outer}{${inner}{${String(body || "").trim()}}}`
        )
        .trim();
    }

    return value;
  }

  function formatForWpsLatex(latex) {
    return cacheGet(wpsCache, String(latex || ""), computeWpsLatex);
  }

  function sanitizeMathML(mathml) {
    const raw = String(mathml || "");
    if (!raw) return "";
    if (typeof DOMParser !== "undefined" && typeof XMLSerializer !== "undefined") {
      try {
        const doc = new DOMParser().parseFromString(raw, "application/xml");
        const root = doc.documentElement;
        if (root && root.localName === "math" && !doc.querySelector("parsererror")) {
          if (!root.getAttribute("xmlns")) root.setAttribute("xmlns", MATHML_NS);
          root.querySelectorAll("script, iframe, object, embed, foreignObject, annotation-xml").forEach((n) => n.remove());
          root.querySelectorAll("*").forEach((el) => {
            for (const attr of Array.from(el.attributes || [])) {
              const name = attr.name.toLowerCase();
              const val = String(attr.value || "").trim().toLowerCase();
              if (name.startsWith("on") || ((name === "href" || name === "xlink:href") && /^javascript:/i.test(val))) {
                el.removeAttribute(attr.name);
              }
            }
          });
          return new XMLSerializer().serializeToString(root);
        }
      } catch {
        // Fall through to string sanitizer below.
      }
    }
    return raw
      .replace(/<\s*(?:script|iframe|object|embed|foreignObject)[^>]*>[\s\S]*?<\s*\/\s*(?:script|iframe|object|embed|foreignObject)\s*>/gi, "")
      .replace(/<\s*(?:script|iframe|object|embed|foreignObject)[^>]*\/?>/gi, "")
      .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
      .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, "");
  }

  function ensureMathMLNamespace(mathml) {
    return sanitizeMathML(mathml);
  }

  function execCommandCopy(text) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.cssText = "position:fixed;left:-9999px;top:0;";
    document.documentElement.append(textarea);
    textarea.select();
    try {
      return document.execCommand("copy");
    } finally {
      textarea.remove();
    }
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    if (execCommandCopy(text)) return true;
    throw new Error("clipboard-copy-failed");
  }

  async function copyAsWordUnicodeMath(formula) {
    if (!isReliableFormulaLatex(formula)) return "word-unicodemath-unreliable";
    const unicodeMath = formatForWordUnicodeMath(formula.latex);
    try {
      await copyToClipboard(unicodeMath);
      return "word-unicodemath";
    } catch {
      throw new Error("word-unicodemath-copy-failed");
    }
  }

  const copyAsMarkdownLatex = (formula) => copyToClipboard(formatLatexForMarkdown(formula.latex, formula.isDisplay));
  const copyAsRawLatex = (formula) => copyToClipboard(stripMathDelimiters(formula.latex));
  const copyAsWpsLatex = (formula) => copyToClipboard(formatForWpsLatex(formula.latex));

  window.CQRFormulaClipboard = {
    copyAsLatex: copyAsMarkdownLatex,
    copyAsMarkdownLatex,
    copyAsRawLatex,
    copyAsWordUnicodeMath,
    copyAsWpsLatex,
    copyLatex: copyAsMarkdownLatex,
    copyToClipboard,
    escapeHtml,
    stripMathDelimiters,
    formatForWordUnicodeMath,
    formatForWordUnicodeMathUncached: computeWordUnicodeMath,
    formatForWpsLatex,
    formatForWpsLatexUncached: computeWpsLatex,
    formatForMarkdownLatex: formatLatexForMarkdown,
    formatLatexForMarkdown,
    formatLatexForWps: formatForWpsLatex,
    normalizeNaryForWpsLatex: computeWpsLatex,
    normalizeSpacedLatexCommands,
    isReliableFormulaLatex,
    sanitizeMathML,
    ensureMathMLNamespace
  };
})();
