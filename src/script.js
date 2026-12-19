// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (View Screen Script)

import { installProofLinks } from "./proof-links.js";
import { installProofStatus } from "./proof-status.js";
import { installMeadowLab } from "./meadow-lab.js";

// 必要なモジュールをインポート
import { EditorState, Compartment, StateEffect, StateField, RangeSetBuilder } from "@codemirror/state";
import { EditorView, lineNumbers, Decoration, ViewPlugin, keymap } from "@codemirror/view";
import { defaultKeymap, insertNewlineAndIndent } from "@codemirror/commands";
import {
  LRLanguage,
  LanguageSupport,
  syntaxHighlighting,
  HighlightStyle,
  syntaxTree,
  foldNodeProp,
  foldInside,
  foldGutter,
  foldService,
  foldEffect,
  unfoldEffect,
  foldedRanges,
  foldKeymap,
  codeFolding,
  indentNodeProp,
} from "@codemirror/language"; // ★ codeFoldingなど
import { parser } from "./mizar-parser.js";
import { tags as t } from "@lezer/highlight";
import { highlighting } from "./highlight.js"; // highlight.js からインポート

// ショートカット定義
const myKeymap = [
  ...defaultKeymap, // 基本的なキー操作（例: Ctrl+Z など）を利用
  ...foldKeymap,
  { key: "Enter", run: insertNewlineAndIndent }, // Enterで改行+インデント
];

// -----------------------------
// スタイルの定義
// -----------------------------
const highlightStyle = HighlightStyle.define([
  { tag: t.controlKeyword, class: "control-keyword" },
  { tag: t.function(t.keyword), class: "function-keyword" },
  { tag: t.definitionKeyword, class: "mizar-block-keyword" },
  { tag: t.moduleKeyword, class: "mizar-section-keyword" },
  { tag: t.keyword, class: "general-keyword" },
  { tag: t.typeName, class: "type-name" },
  { tag: t.meta, class: "meta-info" },
  { tag: t.lineComment, class: "line-comment" },
  { tag: t.paren, class: "paren" },
  { tag: t.brace, class: "brace" },
  { tag: t.squareBracket, class: "square-bracket" },
]);

// -----------------------------
// パーサー設定: 折りたたみ可能なノードを指定
// -----------------------------
let parserWithMetadata = parser.configure({
  props: [
    highlighting,
    foldNodeProp.add({
      DefinitionBlock: foldInside,
      NowBlock: foldInside,
      HerebyBlock: foldInside,
    }),
  ],
});

// -----------------------------
// 言語サポートの定義
// -----------------------------
const mizarLanguage = LRLanguage.define({
  parser: parserWithMetadata,
});

// -----------------------------
// インデントの定義
// -----------------------------
const myIndent = indentNodeProp.add({
  // "Proof" ノードが来たら親のインデント +1 段
  Proof(context) {
    return context.lineIndent(context.node.from) + context.unit;
  },
  DefinitionBlock(context) {
    return context.lineIndent(context.node.from) + context.unit;
  },
  NowBlock(context) {
    return context.lineIndent(context.node.from) + context.unit;
  },
  HerebyBlock(context) {
    return context.lineIndent(context.node.from) + context.unit;
  }
});

// インデント込みの拡張 (mizarWithIndent)
const mizarWithIndent = mizarLanguage.configure({
  props: [myIndent],
});

// ★必要であれば、mizarWithIndent を直接使うか、
// 下記のように mizar() 関数内で呼び出して使ってもOK

// mizar() は インデント拡張なしのバージョン
export function mizar() {
  return new LanguageSupport(mizarLanguage);
}

// -----------------------------
// ブラケット強調のプラグイン (色分けなど)
// -----------------------------
function bracketHighlighter() {
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = this.buildDecorations(view);
      }

      update(update) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = this.buildDecorations(update.view);
        }
      }

      buildDecorations(view) {
        const builder = new RangeSetBuilder();
        const stack = [];
        const colors = [
          "bracket-color-0",
          "bracket-color-1",
          "bracket-color-2",
          "bracket-color-3",
          "bracket-color-4",
        ];

        syntaxTree(view.state).iterate({
          enter: ({ type, from, to }) => {
            if (
              type.is("OpenParen") ||
              type.is("OpenBrace") ||
              type.is("OpenBracket")
            ) {
              stack.push({ type, from, to });
              const level = stack.length % colors.length;
              builder.add(from, to, Decoration.mark({ class: colors[level] }));
            } else if (
              type.is("CloseParen") ||
              type.is("CloseBrace") ||
              type.is("CloseBracket")
            ) {
              const open = stack.pop();
              if (open) {
                const level = (stack.length + 1) % colors.length;
                builder.add(from, to, Decoration.mark({ class: colors[level] }));
              }
            }
          },
        });
        return builder.finish();
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

// -----------------------------
// Compartment, editors,などのグローバル管理
// -----------------------------
const editableCompartment = new Compartment(); // 共有
const editors = (window.editors = window.editors || {});
const lineNumberConfigs = (window.lineNumberConfigs = window.lineNumberConfigs || {});
const editorOrder = (window.editorOrder = window.editorOrder || []);

// エラーデコレーション用
const errorDecorationEffect = StateEffect.define();
const errorDecorationsField = StateField.define({
  create: () => Decoration.none,
  update(decorations, tr) {
    decorations = decorations.map(tr.changes);
    for (let effect of tr.effects) {
      if (effect.is(errorDecorationEffect)) {
        decorations = Decoration.set(effect.value, true);
      }
    }
    return decorations;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// -----------------------------
// Hide/Show 関連
// -----------------------------
const ui = window.mizarUiText || ((en, ja) => /^ja(?:-|$)/i.test(document.documentElement.lang) ? ja : en);
const editorPhrases = EditorState.phrases.of(ui({}, {
  "Fold line": "折りたたむ",
  "Unfold line": "展開する",
  "folded code": "折りたたまれたコード",
  "unfold": "展開する",
  "Folded lines": "折りたたんだ行",
  "Unfolded lines": "展開した行",
  "to": "～",
  "Selection deleted": "選択範囲を削除しました",
  "Control character": "制御文字",
  "close": "閉じる"
}));

// Index complete proofs in a single CodeMirror document, including offscreen
// lines. Each case, suppose, now and hereby has its own "end". The editor's
// highlighting grammar does not model all of those as nested blocks.
function indexProofs(doc) {
  const ranges = [];
  const byLine = new Map();
  const stack = [];
  const tokens = /::[^\n]*|@?[A-Za-z_][A-Za-z_0-9']*/g;
  for (const token of doc.toString().matchAll(tokens)) {
    const word = token[0];
    if (word === "proof" || word === "@proof") {
      stack.push(token.index + word.length);
    } else if (stack.length) {
      if (word === "case" || word === "suppose" || word === "now" || word === "hereby") {
        stack.push(null);
      } else if (word === "end") {
        const from = stack.pop();
        if (from === null || from >= token.index) continue;
        const range = {from, to: token.index};
        ranges.push({range, outer: stack.length === 0});
        const line = doc.lineAt(from).from;
        if (!byLine.has(line) || byLine.get(line).from > from) byLine.set(line, range);
      } else if (/^(theorem|definition|registration|notation|scheme|begin)$/.test(word)) {
        // An unfinished proof being edited must never swallow the next item.
        stack.length = 0;
      }
    }
  }
  return {ranges, byLine};
}

const proofIndex = StateField.define({
  create: state => indexProofs(state.doc),
  update: (value, tr) => tr.docChanged ? indexProofs(tr.newDoc) : value
});
const proofGutter = foldService.of((state, start) => state.field(proofIndex).byLine.get(start) || null);

// Share native CodeMirror folds with the gutter. Open a proof as a whole,
// leaving any separately folded definition, now or hereby block untouched.
function proofActions() {
  const collapse = [], expand = [];
  for (const id of editorOrder) {
    const view = editors[id];
    const {state} = view;
    const {ranges} = state.field(proofIndex);
    if (!ranges.length) continue;
    const closed = new Map();
    foldedRanges(state).between(0, state.doc.length, (from, to) => { closed.set(from, to); });
    const open = [], folded = [];
    for (const {range, outer} of ranges) {
      if (closed.get(range.from) === range.to) folded.push(range);
      else if (outer) open.push(range);
    }
    if (open.length) collapse.push({view, ranges: open});
    if (folded.length) expand.push({view, ranges: folded});
  }
  return {collapse, expand};
}

let proofRefreshPending = false;
function refreshProofControls() {
  if (proofRefreshPending) return;
  proofRefreshPending = true;
  queueMicrotask(() => {
    proofRefreshPending = false;
    const collapse = document.getElementById("mizarCollapseProofs");
    const expand = document.getElementById("mizarExpandProofs");
    if (!collapse || !expand) return;
    const actions = proofActions();
    collapse.hidden = !actions.collapse.length;
    expand.hidden = !actions.expand.length;
  });
}

function proofButton(id, label, action, effect) {
  const button = document.createElement("button");
  button.id = id;
  button.type = "button";
  button.className = "mizar-proof-button";
  button.textContent = label;
  button.hidden = true;
  button.addEventListener("click", () => {
    hidePreview();
    const focused = document.activeElement === button;
    for (const {view, ranges} of proofActions()[action]) {
      view.dispatch({effects: ranges.map(range => effect.of(range))});
    }
    if (focused) queueMicrotask(() => {
      if (button.hidden) button.parentElement.querySelector(".mizar-proof-button:not([hidden])")?.focus({preventScroll:true});
    });
  });
  return button;
}

// Local theorem and definition previews. Positions use CodeMirror's UTF-16 offsets.
// Only resolve unambiguous references to earlier declarations in this article.
const localDeclarations = new Map();
const referenceMarks = StateEffect.define();
const referenceField = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged) return Decoration.none;
    for (const effect of tr.effects) if (effect.is(referenceMarks)) return effect.value;
    return value;
  },
  provide: field => EditorView.decorations.from(field)
});

function previewText(source) {
  const rows = source.replace(/[ \t]+$/gm, "").split("\n").filter(row => row.trim());
  if (!rows.length) return "";
  const indent = rows.reduce((min, row) => Math.min(min, row.search(/\S/)), Infinity);
  return rows.map(row => row.slice(indent)).join("\n");
}

// A definition may contain several declarations. Include the parameters in
// scope, but stop before any correctness conditions and their proofs.
function* namedDefinitions(code) {
  let start = -1;
  let context = "";
  // The MML also uses the literal operator ';' (e.g. TURING_1).
  for (const token of code.matchAll(/\bdefinition\b|';'|;/g)) {
    if (token[0] === "definition") {
      start = token.index + token[0].length;
      context = "";
      continue;
    }
    if (start < 0 || token[0] !== ";") continue;
    const offset = start;
    start = token.index + 1;
    const statement = code.slice(offset, start);
    if (/^\s*(?:let|assume)\s/.test(statement)) {
      context += statement;
      continue;
    }
    if (!/^\s*(?:redefine\s+)?(?:attr|func|mode|pred)\s/.test(statement)) {
      context = "";
      continue;
    }
    const label = /\b(?:means|equals)\s*:\s*([A-Za-z_][A-Za-z_0-9']*)\s*:/.exec(statement);
    if (!label) continue;
    const body = statement.slice(label.index + label[0].length, -1);
    if (!body.trim() || /\b(?:end|proof|theorem|registration)\b/.test(body)) continue;
    // The graph parser also locates a definition at "means" or "equals".
    yield {kind: "definition", name: label[1], start: offset + label.index,
      end: token.index, text: previewText(context + statement)};
  }
}

function* namedTheorems(code) {
  const header = /\btheorem\s+([A-Za-z_][A-Za-z_0-9']*)\s*:/g;
  const stop = /@?\b(?:proof|by|from|theorem|definition|registration|end)\b|;/g;
  for (const match of code.matchAll(header)) {
    const from = match.index + match[0].length;
    stop.lastIndex = from;
    const end = stop.exec(code);
    if (!end || !["proof", "@proof", "by", "from", ";"].includes(end[0])) continue;
    const text = previewText(code.slice(from, end.index));
    if (text) yield {kind: "theorem", name: match[1], start: match.index, end: end.index, text};
  }
}

function indexLocalReferences() {
  hidePreview();
  localDeclarations.clear();
  let line = 1;
  const blocks = editorOrder.map((id, index) => {
    const view = editors[id];
    const doc = view.state.doc;
    const code = doc.toString().replace(/::[^\n]*/g, comment => " ".repeat(comment.length));
    const first = line;
    line += doc.lines;
    for (const item of [...namedTheorems(code), ...namedDefinitions(code)]) {
      const line = first + doc.lineAt(item.start).number - 1;
      localDeclarations.set(item.name, localDeclarations.has(item.name) ? null : {...item, index, line});
    }
    return {view, code, index, first};
  });
  for (const {view, code, index, first} of blocks) {
    const ranges = [];
    const citations = /\b(?:by\s+|from\s+[A-Za-z_][A-Za-z_0-9']*\s*\()([^;]*);/g;
    for (const match of code.matchAll(citations)) {
      const offset = match.index + match[0].length - match[1].length - 1;
      for (const ref of match[1].matchAll(/(?:^|,)\s*([A-Za-z_][A-Za-z_0-9']*)(?=\s*(?:,|\)|$))/g)) {
        const name = ref[1];
        const item = localDeclarations.get(name);
        const pos = offset + ref.index + ref[0].length - name.length;
        if (!item || item.index > index || (item.index === index && pos <= item.end)) continue;
        const origin = first + view.state.doc.lineAt(pos).number - 1;
        ranges.push(Decoration.mark({class: `mizar-local-ref mizar-${item.kind}-ref`, attributes: {
          [`data-mizar-${item.kind}`]: name, "data-origin-line": String(origin),
          "role": "link", "tabindex": "0",
          "aria-label": name + ui(" — Go to line " + item.line, " — " + item.line + " 行目へ移動")
        }}).range(pos, pos + name.length));
      }
    }
    if (ranges.length || view.state.field(referenceField).size) {
      view.dispatch({effects: referenceMarks.of(Decoration.set(ranges, true))});
    }
  }
}

let refreshScheduled = false;
function refreshLocalReferences() {
  hidePreview();
  if (refreshScheduled) return;
  refreshScheduled = true;
  queueMicrotask(() => {
    refreshScheduled = false;
    indexLocalReferences();
  });
}

let preview = null;
let previewTimer;
function hidePreview() {
  clearTimeout(previewTimer);
  if (!preview) return;
  preview.node.removeAttribute("aria-describedby");
  preview.box.remove();
  preview = null;
}

function showPreview(node) {
  clearTimeout(previewTimer);
  if (preview?.node === node) return;
  hidePreview();
  const item = localDeclarations.get(node.dataset.mizarDefinition ?? node.dataset.mizarTheorem);
  if (!item || !node.isConnected) return;
  const box = document.createElement("div");
  box.id = "mizar-theorem-preview";
  box.setAttribute("role", "tooltip");
  const header = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = item.name;
  const line = document.createElement("span");
  line.textContent = ui("Line " + item.line, item.line + " 行目");
  header.append(name, line);
  const statement = document.createElement("pre");
  statement.textContent = item.text;
  const hint = document.createElement("small");
  const editing = node.closest('[contenteditable="true"]');
  const destination = item.kind === "definition" ? ui("the definition", "定義") : ui("the theorem", "定理");
  hint.textContent = editing
    ? ui(`Ctrl / ⌘ + click to jump to ${destination}`, `Ctrl / ⌘ ＋ クリックで${destination}へ移動`)
    : ui(`Click to jump to ${destination}`, `クリックで${destination}へ移動`);
  box.append(header, statement, hint);
  document.body.append(box);
  node.setAttribute("aria-describedby", box.id);
  preview = {node, box};
  const r = node.getBoundingClientRect();
  const w = document.documentElement.clientWidth;
  const h = document.documentElement.clientHeight;
  const gap = 8;
  const left = Math.min(w - box.offsetWidth - gap, r.left);
  box.style.left = Math.max(gap, left) + "px";
  const below = h - r.bottom;
  const above = r.top;
  const onTop = below < box.offsetHeight + 2 * gap && above > below;
  box.style.maxHeight = Math.max(64, (onTop ? above : below) - 2 * gap) + "px";
  box.style.top = (onTop ? r.top - box.offsetHeight - gap : r.bottom + gap) + "px";
  box.onmouseenter = () => clearTimeout(previewTimer);
  box.onmouseleave = hidePreview;
}

function installReferenceLinks() {
  const target = event => event.target.closest?.(".mizarWrapper [data-mizar-theorem], .mizarWrapper [data-mizar-definition]");
  document.addEventListener("mouseover", event => {
    const node = target(event);
    if (!node || node.contains(event.relatedTarget)) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => showPreview(node), 140);
  });
  document.addEventListener("mouseout", event => {
    const node = target(event);
    if (!node || node.contains(event.relatedTarget)) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(hidePreview, 180);
  });
  document.addEventListener("focusin", event => {
    const node = target(event);
    if (node) {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => showPreview(node), 60);
    }
  });
  document.addEventListener("focusout", event => { if (target(event)) hidePreview(); });
  window.addEventListener("resize", hidePreview);
  document.addEventListener("scroll", event => {
    if (preview && !preview.box.contains(event.target)) hidePreview();
  }, true);
  function follow(event) {
    const node = target(event);
    if (!node?.classList.contains("mizar-local-ref")) return;
    if (event.type === "click" && node.closest('[contenteditable="true"]') &&
        !event.ctrlKey && !event.metaKey) return;
    if (event.type === "click" && !window.getSelection().isCollapsed) return;
    const item = localDeclarations.get(node.dataset.mizarDefinition ?? node.dataset.mizarTheorem);
    if (!item) return;
    event.preventDefault();
    jumpToSource(node, item.line, Number(node.dataset.originLine));
  }
  document.addEventListener("click", follow);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") hidePreview();
    // CodeMirror also binds Enter. Don't let its editor keymap change the
    // article when a reader is using the keyboard on a focused reference.
    if (!target(event)?.classList.contains("mizar-local-ref")) return;
    event.stopPropagation();
    if (event.key === "Enter") follow(event);
  }, true);
}

function toggleMizarEditor(wrapper, hide) {
  hidePreview();
  wrapper.classList.toggle("mizar-collapsed", hide);
  const hideButton = wrapper.querySelector(".hide-button");
  const showButton = wrapper.querySelector(".show-button");
  if (hideButton && showButton) {
    hideButton.style.display = hide ? "none" : "inline";
    showButton.style.display = hide ? "inline" : "none";
  }
}

// -----------------------------
// DOMContentLoaded時の初期化
// -----------------------------
document.addEventListener(
  "DOMContentLoaded",
  function () {
    window.mizarInitialized = true;

    const wrappers = document.querySelectorAll(".mizarWrapper");
    if (wrappers.length === 0) {
      console.warn("No Mizar blocks found.");
      return;
    }

    const labels = {Copy:"コピー", Edit:"編集", Reset:"リセット", Compile:"ここまで検証",
      Hide:"隠す", Show:"表示", "Hide All":"すべて隠す",
      "Show All":"すべて表示", "Reset All":"すべてリセット"};
    document.querySelectorAll(".mizarWrapper button, .hideAllContainer button").forEach(button => {
      const en = button.textContent.trim();
      if (Object.hasOwn(labels, en)) button.textContent = ui(en, labels[en]);
    });
    wrappers.forEach((block) => {
      const mizarId = block.id.replace("mizarBlock", "");
      const file = block.querySelector(".file-download");
      if (file) file.title = ui("View or download the entire article", "記事全体を表示・ダウンロード");
      if (!block.querySelector(".editor-container").firstChild) {
        setupMizarBlock(block, mizarId);
      }
    });

    indexLocalReferences();
    installReferenceLinks();

    // Hide/Show ボタン
    const hideButtons = document.querySelectorAll(".hide-button");
    hideButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const parentWrapper = button.closest(".mizarWrapper");
        if (!parentWrapper) return;
        toggleMizarEditor(parentWrapper, true);
      });
    });

    const showButtons = document.querySelectorAll(".show-button");
    showButtons.forEach((button) => {
      button.addEventListener("click", () => {
        const parentWrapper = button.closest(".mizarWrapper");
        if (!parentWrapper) return;
        toggleMizarEditor(parentWrapper, false);
      });
    });

    // Hide All, Show All
    const hideAllButton = document.getElementById("hideAllButton");
    const showAllButton = document.getElementById("showAllButton");
    const resetAllButton = document.getElementById("resetAllButton");

    const toolbar = hideAllButton?.parentNode || document.createElement("div");
    if (!hideAllButton) {
      toolbar.className = "hideAllContainer";
      wrappers[0].before(toolbar);
    }
    const verifyAll = document.createElement("button");
    verifyAll.id = "mizarVerifyAll";
    verifyAll.type = "button";
    verifyAll.textContent = ui("Verify All", "記事全体を検証");
    toolbar.prepend(verifyAll);
    verifyAll.after(
      proofButton("mizarCollapseProofs", ui("Collapse All Proofs", "証明をすべて折りたたむ"), "collapse", foldEffect),
      proofButton("mizarExpandProofs", ui("Expand All Proofs", "証明をすべて展開する"), "expand", unfoldEffect)
    );
    installArticleStatus(verifyAll);
    if (!toolbar.dataset.mizarLegacyLinks) {
      clearFormula = installProofLinks(editorOrder, editors, ui, highlightFormula);
      proofStatus = installProofStatus(toolbar, editorOrder, editors, modified, ui);
      installMeadowLab(editorOrder, editors);
    }
    refreshProofControls();
    if (Number(toolbar.dataset.mizarVersion) > 0 && window.JSINFO?.ACT === "show") {
      addZipDownload(toolbar);
    }
    const last = wrappers[wrappers.length - 1];
    verifyAll.addEventListener("click", () => verifyThrough(last, toolbar));

    if (hideAllButton && showAllButton) {
      hideAllButton.addEventListener("click", (e) => {
        toggleAllWrappers(true);
        hideAllButton.style.display = "none";
        showAllButton.style.display = "";
        e.target.blur();
      });

      showAllButton.addEventListener("click", (e) => {
        toggleAllWrappers(false);
        showAllButton.style.display = "none";
        hideAllButton.style.display = "";
        e.target.blur();
      });
    }

    function toggleAllWrappers(hide) {
      const allWrappers = document.querySelectorAll(".mizarWrapper");
      allWrappers.forEach((wrapper) => {
        toggleMizarEditor(wrapper, hide);
      });
    }

    // Reset All ボタン
    if (resetAllButton) {
      resetAllButton.addEventListener("click", (e) => {
        const allWrappers = document.querySelectorAll(".mizarWrapper");
        allWrappers.forEach((wrapper) => {
          const resetBtn = wrapper.querySelector("button[id^='resetButton']");
          if (resetBtn) {
            resetBtn.click();
          }
        });
        // An explicit reset of the whole article also clears unchanged prefixes.
        invalidateFrom(0);
        redrawDiagnostics();
        e.target.blur();
      });
    }
  },
  { once: true }
);

// -----------------------------
// Store each result against the last block included in that verification.
const results = new Map();
const pending = new Set();
const modified = new Set();
let proofStatus, clearFormula;

// Only a check through the last block covers the whole article. Partial
// checks retain their own scoped panels, even during a full verification.
const stateLabels = {
  unverified: ui("Unverified", "未検証"),
  modified: ui("Modified", "変更あり"),
  verifying: ui("Verifying…", "検証中…"),
  verified: ui("Verified", "検証済み"),
  failed: ui("Failed", "検証失敗"),
  incomplete: ui("Incomplete", "検証未完了")
};
const articleStatus = document.createElement("span");
const floatingStatus = document.createElement("span");

function installArticleStatus(button) {
  articleStatus.id = "mizarArticleStatus";
  articleStatus.className = "mizar-status";
  articleStatus.setAttribute("role", "status");
  articleStatus.setAttribute("aria-atomic", "true");
  button.after(articleStatus);
  // Leave the original in the layout so pinning the readout never moves the controls.
  if (window.IntersectionObserver) {
    floatingStatus.className = "mizar-status mizar-floating-status";
    floatingStatus.hidden = true;
    floatingStatus.setAttribute("aria-hidden", "true");
    document.body.append(floatingStatus);
    new IntersectionObserver(([entry]) => {
      floatingStatus.hidden = entry.isIntersecting || entry.boundingClientRect.bottom > 0;
    }).observe(articleStatus);
  }
  refreshArticleStatus();
}

function refreshArticleStatus() {
  const full = results.get(editorOrder.length - 1);
  const state = full?.state || (modified.size ? "modified" : "unverified");
  const temporary = full?.temporary ? ui("Temporary edit · ", "一時編集版　") : "";
  const text = temporary + stateLabels[state];
  const revision = full?.panel.querySelector(".mizar-revision") || articleStatus.parentNode?.dataset.mizarRevisionDate;
  const scope = revision ? ui("Past revision · Entire article", "過去版・記事全体") : ui("Entire article", "記事全体");
  const description = scope + ui(" · ", "　") + text;
  if (articleStatus.title === description) return;
  articleStatus.dataset.state = floatingStatus.dataset.state = state;
  articleStatus.textContent = text;
  articleStatus.title = description;
  articleStatus.setAttribute("aria-label", description);
  floatingStatus.textContent = description;
}

function redrawDiagnostics() {
  for (const id of editorOrder) {
    const target = editors[id];
    const marks = [];
    for (const result of results.values()) {
      if (result.marks.has(target)) marks.push(...result.marks.get(target));
    }
    if (marks.length || target.state.field(errorDecorationsField).size) {
      target.dispatch({effects: errorDecorationEffect.of(marks)});
    }
  }
}

function invalidateFrom(first) {
  proofStatus?.invalidate(first);
  for (const [index, result] of results) {
    if (index < first) continue;
    result.panel.remove();
    results.delete(index);
  }
  refreshArticleStatus();
}

function calculateStartLineNumber(targetMizarId) {
  let totalLines = 1;
  for (let mizarId of editorOrder) {
    if (mizarId === targetMizarId) {
      break;
    }
    totalLines += editors[mizarId].state.doc.lines;
  }
  return totalLines;
}

function adjustLineNumbersForAllEditors() {
  let totalLines = 1;
  for (let mizarId of editorOrder) {
    const editor = editors[mizarId];
    const startLine = totalLines;
    const lineNumberExtension = lineNumbers({
      formatNumber: (number) => `${number + startLine - 1}`,
    });
    editor.dispatch({
      effects: lineNumberConfigs[mizarId].reconfigure(lineNumberExtension),
    });
    totalLines += editor.state.doc.lines;
  }
}

function getEditorForGlobalLine(globalLine) {
  let currentLine = 1;
  for (let mizarId of editorOrder) {
    const editor = editors[mizarId];
    const editorLines = editor.state.doc.lines;
    if (globalLine >= currentLine && globalLine < currentLine + editorLines) {
      return { editor, localLine: globalLine - currentLine + 1 };
    }
    currentLine += editorLines;
  }
  return null;
}

// -----------------------------
// エディタの初期設定
// -----------------------------
function setupMizarBlock(mizarBlock, mizarId) {
  const editorContainer = mizarBlock.querySelector(".editor-container");
  editorContainer.id = `editorContainer${mizarId}`;
  const editorContent = editorContainer.getAttribute("data-content");

  const tempDiv = document.createElement("div");
  tempDiv.innerHTML = editorContent;
  const decodedContent = tempDiv.textContent || tempDiv.innerText || "";

  const lineNumberConfig = new Compartment();
  lineNumberConfigs[mizarId] = lineNumberConfig;

  // codeFolding()を追加して折りたたみを有効化
  // ※ここで mizarWithIndent を使いたい場合は差し替えます
  const editor = new EditorView({
    state: EditorState.create({
      doc: decodedContent,
      extensions: [
        editorPhrases,
        proofIndex,
        proofGutter,
        lineNumberConfig.of(
          lineNumbers({
            formatNumber: (number) =>
              `${number + calculateStartLineNumber(mizarId) - 1}`,
          })
        ),
        editableCompartment.of(EditorView.editable.of(false)),
        syntaxHighlighting(highlightStyle),
        codeFolding(), // ★ 折りたたみ
        foldGutter(),
        keymap.of(myKeymap), // ← キーマップを登録
        bracketHighlighter(),
        EditorView.updateListener.of((update) => {
          if (update.docChanged || foldedRanges(update.startState) !== foldedRanges(update.state)) {
            refreshProofControls();
          }
          if (update.docChanged && !update.startState.doc.eq(update.state.doc)) {
            if (update.state.doc.eq(initialDoc)) modified.delete(mizarId);
            else modified.add(mizarId);
            const first = editorOrder.indexOf(mizarId);
            invalidateFrom(first);
            refreshLocalReferences();
            queueMicrotask(() => {
              adjustLineNumbersForAllEditors();
              clearJump();
              clearFormula?.();
              redrawDiagnostics();
              for (const id of editorOrder.slice(first)) {
                const graph = document.getElementById("outputmizarBlock" + id);
                if (graph && graph.hasChildNodes()) {
                  graph.replaceChildren();
                  graph.style.display = "none";
                }
              }
            });
          }
        }),
        referenceField,
        jumpField,
        formulaField,
        errorDecorationsField,
        mizarWithIndent,
      ],
    }),
    parent: editorContainer,
  });

  window.editors[mizarId] = editor;
  editorOrder.push(mizarId);
  const initialDoc = editor.state.doc;

  // ボタン系
  const editButton = mizarBlock.querySelector("button[id^='editButton']");
  const compileButton = mizarBlock.querySelector("button[id^='compileButton']");
  const resetButton = mizarBlock.querySelector("button[id^='resetButton']");
  const graphButton = mizarBlock.querySelector("button[id^='graphButton']");

  // Keep the live notice outside CodeMirror's document and its exported text.
  const editNotice = document.createElement("div");
  editNotice.className = "mizar-edit-notice";
  editNotice.setAttribute("role", "status");
  editorContainer.prepend(editNotice);

  graphButton.textContent = ui("Dependencies", "依存関係");
  compileButton.type = "button";
  compileButton.textContent = ui("Verify to Here", "ここまで検証");
  compileButton.style.display = "inline-block";
  editButton.addEventListener("click", () => {
    editor.dispatch({
      effects: editableCompartment.reconfigure(EditorView.editable.of(true)),
    });
    editButton.style.display = "none";
    resetButton.style.display = "inline";
    editNotice.textContent = ui("Temporary edits. Changes are not saved to the wiki page.",
      "一時編集です。Wiki本文には保存されません。");
  });

  compileButton.addEventListener("click", () => verifyThrough(mizarBlock, editorContainer.parentNode));

  resetButton.addEventListener("click", () => {
    editor.dispatch({
      changes: modified.has(mizarId) ? {from: 0, to: editor.state.doc.length, insert: initialDoc} : undefined,
      effects: editableCompartment.reconfigure(EditorView.editable.of(false)),
    });

    editButton.style.display = "inline";
    resetButton.style.display = "none";
    editNotice.textContent = "";
  });

  graphButton.addEventListener("click", () => {
    if (mizarBlock.isRequestInProgress) return;
    mizarBlock.isRequestInProgress = true;

    // スピナー表示（任意）
    const spinner = document.createElement("div");
    spinner.className = "loading-spinner";
    spinner.textContent = ui("Preparing graph…", "グラフを準備中…");
    graphButton.parentNode.insertBefore(spinner, graphButton.nextSibling);

    startGraphVisualization(mizarBlock, mizarId)
      .finally(() => {
        spinner.remove();
        mizarBlock.isRequestInProgress = false;
      });
  });

}

// -----------------------------
// 行スクロール関連
// -----------------------------
function scrollToLine(editor, line, effects = []) {
  toggleMizarEditor(editor.dom.closest(".mizarWrapper"), false);
  const pos = editor.state.doc.line(line).from;
  foldedRanges(editor.state).between(pos, pos, (from, to) => {
    effects.push(unfoldEffect.of({from, to}));
  });
  effects.push(EditorView.scrollIntoView(pos, {y: "center"}));
  editor.dispatch({effects});
  editor.requestMeasure();
}

function rangeLabel(index) {
  const n = index + 1;
  const count = editorOrder.length;
  const range = n === 1 ? ui("Block 1", "第1ブロック")
      : ui("Blocks 1–" + n, "第1～" + n + "ブロック");
  if (n === count) return ui("Entire article (" + range + ")", "記事全体（" + range + "）");
  return range;
}

async function verifyThrough(block, container) {
  const index = editorOrder.indexOf(block.id.replace("mizarBlock", ""));
  if (index < 0 || pending.has(index)) return;
  const buttons = [block.querySelector(".compile-button")];
  if (index === editorOrder.length - 1) buttons.push(document.getElementById("mizarVerifyAll"));
  const panel = document.createElement("div");
  panel.className = "cm-error-panel mizar-result";
  const previous = results.get(index);
  if (previous) previous.panel.remove();
  const temporary = editorOrder.slice(0, index + 1).some(id => modified.has(id));
  const result = {panel, marks: new Map(), temporary, state: "verifying"};
  results.set(index, result);
  refreshArticleStatus();
  redrawDiagnostics();
  if (container.classList.contains("hideAllContainer")) container.append(panel);
  else container.prepend(panel);
  const content = getCombinedContentUntil(block);
  const current = () => results.get(index) === result;
  const proofJob = proofStatus?.start(index, panel);
  const mark = ({line, column, message}, link) => {
    const info = getEditorForGlobalLine(line);
    if (!info) return;
    const {editor: target, localLine} = info;
    proofStatus?.mark(proofJob, target, Number(line));
    link.href = "#";
    link.className = "error-link";
    link.onclick = event => {
      event.preventDefault();
      scrollToLine(target, localLine);
    };
    const row = target.state.doc.line(localLine);
    if (!row.length) return;
    const from = Math.min(row.to - 1, row.from + Math.max(0, column - 1));
    const ranges = result.marks.get(target) || [];
    ranges.push(Decoration.mark({class: "error-underline", attributes: {
      title: message + ui(" (Ln " + line + ", Col " + column + ")", "（" + line + "行 " + column + "列）")
    }}).range(from, from + 1));
    result.marks.set(target, ranges);
  };
  pending.add(index);
  buttons.forEach(button => { button.disabled = true; });
  try {
    if (!window.runMizarCheck) {
      panel.textContent = ui("Refresh the plugin scripts.", "ページを再読み込みしてください。");
      panel.style.backgroundColor = "#fcc";
      return;
    }
    const outcome = await window.runMizarCheck("view", content, panel, current, mark, rangeLabel(index), temporary);
    if (outcome === "verified" || outcome === "failed") result.state = outcome;
    if (current()) redrawDiagnostics();
  } finally {
    if (current()) {
      if (result.state === "verifying") result.state = "incomplete";
      proofStatus?.complete(proofJob, result.state);
      refreshArticleStatus();
    }
    pending.delete(index);
    buttons.forEach(button => { button.disabled = false; });
  }
}

// ★ Graph 可視化処理
//-----------------------------
// Each navigation level owns its decoration. Following a definition and
// returning to its reference leaves the original formula target highlighted.
function lineHighlight() {
  const effect = StateEffect.define();
  const field = StateField.define({
    create: () => Decoration.none,
    update(value, tr) {
      if (tr.docChanged) return Decoration.none;
      for (const change of tr.effects) {
        if (change.is(effect)) return change.value;
      }
      return value;
    },
    provide: field => EditorView.decorations.from(field)
  });
  return [effect, field];
}
const [jumpEffect, jumpField] = lineHighlight();
const [formulaEffect, formulaField] = lineHighlight();

function highlightFormula(editor, row) {
  if (!row) {
    editor.dispatch({effects: formulaEffect.of(Decoration.none)});
    return;
  }
  const mark = Decoration.line({class: "mizar-proof-target"}).range(row.from);
  scrollToLine(editor, row.number, [formulaEffect.of(Decoration.set([mark]))]);
}

let jump = null;
function clearJump() {
  if (!jump) return;
  const {editor, back} = jump;
  jump = null;
  back.remove();
  editor.dispatch({effects: jumpEffect.of(Decoration.none)});
}

function jumpToSource(node, line, origin = null) {
  hidePreview();
  const info = getEditorForGlobalLine(line);
  if (!info) return;
  clearJump();
  const {editor, localLine} = info;
  const wrapper = editor.dom.closest(".mizarWrapper");
  toggleMizarEditor(wrapper, false);
  const pos = editor.state.doc.line(localLine).from;
  const effects = [];
  foldedRanges(editor.state).between(pos, pos, (from, to) => {
    effects.push(unfoldEffect.of({from, to}));
  });
  effects.push(jumpEffect.of(Decoration.set([
    Decoration.line({class:"mizar-jump-target"}).range(pos)
  ])), EditorView.scrollIntoView(pos, {y:"center"}));
  editor.dispatch({effects});
  const back = document.createElement("button");
  back.className = "mizar-jump-back";
  back.type = "button";
  back.textContent = origin ? ui("↩ Back to reference", "↩ 参照元に戻る")
    : ui("↩ Back to graph", "↩ グラフに戻る");
  back.onclick = () => {
    clearJump();
    if (origin) {
      const source = getEditorForGlobalLine(origin);
      if (source) scrollToLine(source.editor, source.localLine);
      if (node.isConnected) node.focus({preventScroll:true});
      hidePreview();
      return;
    }
    if (!node.isConnected) return;
    node.focus({preventScroll:true});
    node.scrollIntoView({block:"center"});
  };
  document.body.append(back);
  jump = {editor, back, node};
  back.focus({preventScroll:true});
  editor.requestMeasure({
    read: view => view.dom.querySelector(".mizar-jump-target"),
    write: el => {
      if (jump?.node === node && el) el.scrollIntoView({block:"center"});
    }
  });
}

function wireGraph(out, title) {
  const svg = out.querySelector("svg");
  if (!svg) return;
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", title);
  for (const node of svg.querySelectorAll("g[data-mizar-line]")) {
    const line = Number(node.dataset.mizarLine);
    if (!Number.isSafeInteger(line) || !getEditorForGlobalLine(line)) continue;
    const name = Array.from(node.querySelectorAll("text"), t => t.textContent).join(" ");
    const label = name + ui(" — Go to line " + line, " — " + line + " 行目へ移動");
    const title = node.querySelector("title");
    const item = localDeclarations.get(name);
    if (item?.line === line) {
      node.setAttribute("data-mizar-" + item.kind, name);
      title?.remove();
    } else if (title) title.textContent = label;
    node.setAttribute("aria-label", label);
    node.setAttribute("role", "link");
    node.setAttribute("tabindex", "0");
    node.addEventListener("click", () => jumpToSource(node, line));
    node.addEventListener("keydown", event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        jumpToSource(node, line);
      }
    });
  }
}

async function startGraphVisualization(mizarBlock, mizarId) {
  const scope = rangeLabel(editorOrder.indexOf(mizarId));
  const title = ui("Dependencies — " + scope, scope + "の依存関係");
  const combined = getCombinedContentUntil(mizarBlock);   // 既存関数を再利用
  const data = "content=" + encodeURIComponent(combined);
  const out = document.getElementById("outputmizarBlock" + mizarId);
  const unavailable = ui("Graph unavailable", "グラフを生成できませんでした。");

  try {
    const res = await fetch(
      DOKU_BASE + "lib/exe/ajax.php?call=view_graph",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: data,
      }
    );

    // ── JSON を 1 変数で受けて衝突を回避 ──
    const json = await res.json();
    if (combined !== getCombinedContentUntil(mizarBlock)) return;
    if (jump && out.contains(jump.node)) clearJump();
    if (res.ok && json.success) {
      /* ▼ SVG と X ボタンをまとめて挿入 */
      out.innerHTML =
        `<div class="graph-wrapper">
          <strong class="mizar-graph-scope">${title}</strong>
          <button class="close-graph" type="button" title="${ui("Close","閉じる")}" aria-label="${ui("Close graph","グラフを閉じる")}">✖</button>
          <small>${ui("Solid arrows show explicit references. Dashed arrows show dependencies inferred from registrations.",
            "実線は明示的な参照、破線は登録から推定した依存関係です。")}<br>${ui("Select a local node to jump to its source.", "記事内のノードを選ぶと該当行に移動します。")}</small>
          ${json.data.svg}
        </div>`;
      out.style.display = 'block';

      wireGraph(out, title);
      out.querySelector('.close-graph').addEventListener('click', () => {
        if (jump && out.contains(jump.node)) clearJump();
        out.innerHTML = '';
        out.style.display = 'none';
      });
    } else {
      const info = json.data && (json.data.limit || json.data);
      const message = window.mizarLimitMessage && window.mizarLimitMessage(info);
      out.textContent = message || window.mizarServerMessage?.(json.message, unavailable) || unavailable;
      out.style.display = 'block';
    }

  } catch (e) {
    console.error(e);
    if (combined !== getCombinedContentUntil(mizarBlock)) return;
    out.textContent = unavailable + " " + (e instanceof SyntaxError
      ? ui("Invalid server response.", "サーバーからの応答を読み取れません。")
      : ui("Please retry.", "再実行してください。"));
    out.style.display = "block";
  }
}

function getCombinedContentUntil(mizarBlock) {
  let combinedContent = "";
  const mizarBlocks = document.querySelectorAll(".mizarWrapper");
  const blockIndex = Array.from(mizarBlocks).indexOf(mizarBlock);

  for (let i = 0; i <= blockIndex; i++) {
    const mizarId = editorOrder[i];
    const editor = editors[mizarId];
    if (editor && editor.state) {
      const blockContent = editor.state.doc.toString();
      combinedContent += blockContent + "\n";
    }
  }
  return combinedContent;
}

// -----------------------------
// ファイル作成関連
// -----------------------------
function addZipDownload(toolbar) {
  const button = document.createElement("button");
  button.type = "button";
  button.id = "mizarDownloadZip";
  const label = ui("Download ZIP", "一括ダウンロード");
  button.textContent = label;
  button.title = ui("Download the full article (.miz), including current edits, and any vocabulary files (.voc) saved on this page",
    "一時的な編集を含む記事全文（.miz）と、このページに保存した語彙（.voc）をZIPでダウンロード");
  const error = document.createElement("div");
  error.className = "mizar-zip-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  toolbar.append(button, error);

  button.addEventListener("click", async () => {
    error.hidden = true;
    button.disabled = true;
    button.textContent = ui("Preparing ZIP…", "ZIP作成中…");
    let message = ui("ZIP download failed. Please retry.", "ZIPをダウンロードできませんでした。再度お試しください。");
    try {
      const body = new URLSearchParams({
        id: JSINFO.id, version: toolbar.dataset.mizarVersion, sectok: toolbar.dataset.mizarToken,
        content: collectMizarContents()
      });
      const response = await fetch(DOKU_BASE + "lib/exe/ajax.php?call=mizar_download_zip", {
        method: "POST", body
      });
      const type = response.headers.get("Content-Type") || "";
      if (type.startsWith("application/json")) {
        const data = await response.json();
        message = window.mizarServerMessage?.(data.message, message) || message;
      }
      const name = /filename="([a-z0-9_]+\.zip)"/i.exec(response.headers.get("Content-Disposition") || "");
      if (!response.ok || !type.startsWith("application/zip") || !name) throw new Error();
      const blob = await response.blob();
      if (!blob.size) throw new Error();
      const link = document.createElement("a");
      link.download = name[1];
      link.href = URL.createObjectURL(blob);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      error.textContent = message;
      error.hidden = false;
    } finally {
      button.textContent = label;
      button.disabled = false;
    }
  });
}

window.createMizarFile = async function (filename) {
  const combinedContent = collectMizarContents();
  if (!combinedContent) {
    console.error("Error: Combined content is empty.");
    return;
  }
  if (!filename.endsWith(".miz")) {
    filename += ".miz";
  }

  try {
    const response = await fetch(DOKU_BASE + "lib/exe/ajax.php?call=create_combined_file", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body:
        "content=" +
        encodeURIComponent(combinedContent) +
        "&filename=" +
        encodeURIComponent(filename),
    });

    if (!response.ok) {
      console.error("Failed to create file: Network response was not ok");
      return;
    }

    const data = await response.json();
    if (data.success) {
      console.log("File created successfully:", filename);

      const blob = new Blob([data.data.content], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);

      const contentWindow = window.open("", "_blank");
      contentWindow.document.write(
        "<pre>" +
          data.data.content
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;") +
          "</pre>"
      );
      contentWindow.document.title = filename;
      contentWindow.document.documentElement.lang = document.documentElement.lang || "en";

      const downloadLink = contentWindow.document.createElement("a");
      downloadLink.href = url;
      downloadLink.download = filename;
      downloadLink.textContent = ui("Download the file", "ファイルをダウンロード");
      downloadLink.style.display = "block";
      downloadLink.style.marginTop = "10px";
      contentWindow.document.body.appendChild(downloadLink);

      contentWindow.addEventListener("unload", () => {
        URL.revokeObjectURL(url);
      });
    } else {
      console.error("Failed to create file:", data.message);
    }
  } catch (error) {
    console.error("Error creating file:", error);
  }
};

function collectMizarContents() {
  let combinedContent = "";
  for (let mizarId of editorOrder) {
    const editor = editors[mizarId];
    if (editor && editor.state) {
      combinedContent += editor.state.doc.toString() + "\n";
    }
  }
  return combinedContent;
}

// -----------------------------
// Copyボタンの実装
// -----------------------------
document.addEventListener("DOMContentLoaded", () => {
  const copyButtons = document.querySelectorAll(".copy-button");
  copyButtons.forEach((button) => {
    button.addEventListener("click", (event) => {
      const buttonElement = event.currentTarget;
      const mizarIdRaw = buttonElement.dataset.mizarid;
      const mizarId = mizarIdRaw.replace("mizarBlock", "");

      if (!editors[mizarId]) {
        console.error("エディタが見つかりません: ", mizarIdRaw);
        return;
      }

      const editor = editors[mizarId];
      const content = editor.state.doc.toString();

      navigator.clipboard
        .writeText(content)
        .then(() => {
          buttonElement.textContent = ui("Copied!", "コピーしました");
          buttonElement.disabled = true;

          setTimeout(() => {
            buttonElement.textContent = ui("Copy", "コピー");
            buttonElement.disabled = false;
          }, 2000);
        })
        .catch((err) => {
          console.error("コピーに失敗しました: ", err);
        });
    });
  });
});
