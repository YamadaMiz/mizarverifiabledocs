// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (View Screen Script)

// 必要なモジュールをインポート
import { EditorState, Compartment, StateEffect, StateField, RangeSetBuilder } from "@codemirror/state";
import { EditorView, lineNumbers, showPanel, Decoration, ViewPlugin, keymap } from "@codemirror/view";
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
      Proof: foldInside,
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
const ui = (en, ja) => /^ja(?:-|$)/i.test(document.documentElement.lang) ? ja : en;

function toggleMizarEditor(wrapper, hide) {
  const elementsToToggle = wrapper.querySelectorAll(
    ".editor-container, .copy-button, .edit-button, .reset-button, .compile-button"
  );
  elementsToToggle.forEach((el) => {
    if (hide && el.dataset.mizarDisplay === undefined) {
      el.dataset.mizarDisplay = el.style.display;
      el.style.display = "none";
    } else if (!hide && el.dataset.mizarDisplay !== undefined) {
      el.style.display = el.dataset.mizarDisplay;
      delete el.dataset.mizarDisplay;
    }
  });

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

    const labels = {Copy:"コピー", Edit:"編集", Reset:"リセット", Compile:"検証",
      Hide:"隠す", Show:"表示", Graph:"グラフ", "Hide All":"すべて隠す",
      "Show All":"すべて表示", "Reset All":"すべてリセット"};
    document.querySelectorAll(".mizarWrapper button, .hideAllContainer button").forEach(button => {
      const en = button.textContent.trim();
      if (Object.hasOwn(labels, en)) button.textContent = ui(en, labels[en]);
    });
    wrappers.forEach((block) => {
      const mizarId = block.id.replace("mizarBlock", "");
      if (!block.querySelector(".editor-container").firstChild) {
        setupMizarBlock(block, mizarId);
      }
    });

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
        e.target.blur();
      });
    }
  },
  { once: true }
);

// -----------------------------
// エラー表示パネル
// -----------------------------
const toggleErrorPanel = StateEffect.define();
const errorPanelState = StateField.define({
  create: () => null,
  update(value, tr) {
    for (let e of tr.effects) {
      if (e.is(toggleErrorPanel)) value = e.value;
    }
    return value;
  },
  provide: (f) => showPanel.from(f, (val) => (val ? createPanel(val) : null)),
});

function createPanel(dom) {
  return () => ({ dom });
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
          if (update.docChanged) {
            queueMicrotask(() => {
              adjustLineNumbersForAllEditors();
              clearJump();
              for (const id of editorOrder.slice(editorOrder.indexOf(mizarId))) {
                const view = editors[id];
                const graph = document.getElementById("outputmizarBlock" + id);
                if (graph && graph.hasChildNodes()) {
                  graph.replaceChildren();
                  graph.style.display = "none";
                }
                if (view.state.field(errorPanelState) || view.state.field(errorDecorationsField).size) {
                  view.dispatch({effects: [toggleErrorPanel.of(null), errorDecorationEffect.of([])]});
                }
              }
            });
          }
        }),
        jumpField,
        errorPanelState,
        errorDecorationsField,
        mizarWithIndent,
      ],
    }),
    parent: editorContainer,
  });

  window.editors[mizarId] = editor;
  editorOrder.push(mizarId);

  // ボタン系
  const editButton = mizarBlock.querySelector("button[id^='editButton']");
  const compileButton = mizarBlock.querySelector("button[id^='compileButton']");
  const resetButton = mizarBlock.querySelector("button[id^='resetButton']");
  const graphButton = mizarBlock.querySelector("button[id^='graphButton']");

  editButton.addEventListener("click", () => {
    editor.dispatch({
      effects: editableCompartment.reconfigure(EditorView.editable.of(true)),
    });
    editButton.style.display = "none";
    compileButton.style.display = "inline";
    resetButton.style.display = "inline";
  });

  compileButton.addEventListener("click", () => {
      if (mizarBlock.isRequestInProgress) {
          return;
      }
      mizarBlock.isRequestInProgress = true;

      // Spinnerを表示 (この処理を追加)
      const spinner = document.createElement('div');
      spinner.className = 'loading-spinner';
      spinner.innerHTML = 'Loading...';
      compileButton.parentNode.insertBefore(spinner, compileButton.nextSibling);

      startMizarCompilation(mizarBlock, toggleErrorPanel, mizarId).finally(() => {
          // Spinnerを削除 (レスポンス後に削除)
          spinner.remove();
          mizarBlock.isRequestInProgress = false;
      });
  });

  resetButton.addEventListener("click", async () => {
    const initialContent = editorContainer.getAttribute("data-content");
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = initialContent;
    const decodedContent = tempDiv.textContent || tempDiv.innerText || "";

    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: decodedContent },
    });

    editor.dispatch({
      effects: editableCompartment.reconfigure(EditorView.editable.of(false)),
    });

    editButton.style.display = "inline";
    compileButton.style.display = "none";
    resetButton.style.display = "none";

    editor.dispatch({
      effects: toggleErrorPanel.of(null),
    });
    editor.dispatch({
      effects: errorDecorationEffect.of([]),
    });

  });

  graphButton.addEventListener("click", () => {
    if (mizarBlock.isRequestInProgress) return;
    mizarBlock.isRequestInProgress = true;

    // スピナー表示（任意）
    const spinner = document.createElement("div");
    spinner.className = "loading-spinner";
    spinner.textContent = "Visualizing...";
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
function scrollToLine(editor, line) {
  const lineInfo = editor.state.doc.line(line);
  editor.dispatch({
    effects: EditorView.scrollIntoView(lineInfo.from, {y: "center"}),
  });
}

// -----------------------------
// コンパイル開始
// -----------------------------
async function startMizarCompilation(mizarBlock, toggleErrorPanel, mizarId) {
  const editor = editors[mizarId];
  const content = getCombinedContentUntil(mizarBlock);
  const panel = document.createElement("div");
  panel.className = "cm-error-panel";
  for (const id of editorOrder.slice(0, editorOrder.indexOf(mizarId) + 1)) {
    editors[id].dispatch({effects: errorDecorationEffect.of([])});
  }
  editor.dispatch({effects: toggleErrorPanel.of(panel)});
  const current = () => editor.state.field(errorPanelState) === panel &&
    getCombinedContentUntil(mizarBlock) === content;
  const marks = new Map();
  if (!window.runMizarCheck) {
    panel.textContent = "Please refresh the plugin scripts.";
    panel.style.backgroundColor = "#fcc";
    return;
  }
  await window.runMizarCheck("view", content, panel, current, ({line, column, message}, link) => {
    const info = getEditorForGlobalLine(line);
    if (!info) return;
    const {editor: target, localLine} = info;
    link.href = "#";
    link.className = "error-link";
    link.onclick = event => {
      event.preventDefault();
      scrollToLine(target, localLine);
    };
    const row = target.state.doc.line(localLine);
    if (!row.length) return;
    const from = Math.min(row.to - 1, row.from + Math.max(0, column - 1));
    const ranges = marks.get(target) || [];
    ranges.push(Decoration.mark({class: "error-underline", attributes: {
      title: message + " (Ln " + line + ", Col " + column + ")"
    }}).range(from, from + 1));
    marks.set(target, ranges);
    target.dispatch({effects: errorDecorationEffect.of(ranges.slice())});
  });
  editor.requestMeasure();
}

// ★ Graph 可視化処理
//-----------------------------
const jumpEffect = StateEffect.define();
const jumpField = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged) return Decoration.none;
    for (const effect of tr.effects) {
      if (effect.is(jumpEffect)) return effect.value;
    }
    return value;
  },
  provide: field => EditorView.decorations.from(field)
});
let jump = null;
function clearJump() {
  if (!jump) return;
  const {editor, back} = jump;
  jump = null;
  back.remove();
  editor.dispatch({effects: jumpEffect.of(Decoration.none)});
}

function jumpToSource(node, line) {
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
  back.textContent = ui("↩ Back to graph", "↩ グラフに戻る");
  back.onclick = () => {
    clearJump();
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

function wireGraph(out) {
  const svg = out.querySelector("svg");
  if (!svg) return;
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", ui("Mizar dependencies", "Mizar の依存関係"));
  for (const node of svg.querySelectorAll("g[data-mizar-line]")) {
    const line = Number(node.dataset.mizarLine);
    if (!Number.isSafeInteger(line) || !getEditorForGlobalLine(line)) continue;
    const name = Array.from(node.querySelectorAll("text"), t => t.textContent).join(" ");
    const label = name + ui(" — Go to line " + line, " — " + line + " 行目へ移動");
    node.querySelector("title").textContent = label;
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
  const combined = getCombinedContentUntil(mizarBlock);   // 既存関数を再利用
  const data = "content=" + encodeURIComponent(combined);

  try {
    const res = await fetch(
      DOKU_BASE + "lib/exe/ajax.php?call=view_graph",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: data,
      }
    );
    if (!res.ok) throw new Error("network error");

    // ── JSON を 1 変数で受けて衝突を回避 ──
    const json = await res.json();
    const out  = mizarBlock.querySelector(`#outputmizarBlock${mizarId}`);

    if (combined !== getCombinedContentUntil(mizarBlock)) return;
    if (jump && out.contains(jump.node)) clearJump();
    if (json.success) {
      /* ▼ SVG と X ボタンをまとめて挿入 */
      out.innerHTML =
        `<div class="graph-wrapper">
          <button class="close-graph" type="button" title="${ui("Close","閉じる")}">✖</button>
          <small>${document.documentElement.lang.startsWith("ja")
            ? "実線は明示的な参照、破線は登録から推定した依存関係です。"
            : "Solid arrows show explicit references. Dashed arrows show dependencies inferred from registrations."}<br>${ui("Select a local node to jump to its source.", "記事内のノードを選ぶと該当行に移動します。")}</small>
          ${json.data.svg}
        </div>`;
      out.style.display = 'block';

      wireGraph(out);
      out.querySelector('.close-graph').addEventListener('click', () => {
        if (jump && out.contains(jump.node)) clearJump();
        out.innerHTML = '';
        out.style.display = 'none';
      });
    } else {
      out.textContent = json.message || "Graph unavailable";
      out.style.display = 'block';
    }

  } catch (e) {
    console.error(e);
    alert("Graph generation failed: " + e.message);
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
