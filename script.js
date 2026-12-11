// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (Source View Script)

"use strict";
document.addEventListener('DOMContentLoaded', function() {
    const editButtons = document.querySelector('.editButtons');
    if (editButtons && !document.getElementById('edbtn__miz2prel')) {
        const isFullEdit = document.location.search.includes('&do=edit');

        if (isFullEdit) {
            const miz2prelButton = document.createElement('button');
            miz2prelButton.textContent = 'miz2prel';
            miz2prelButton.id = 'edbtn__miz2prel';
            miz2prelButton.type = 'button';
            miz2prelButton.classList.add('miz2prel-button');

            const clearButton = document.createElement('button');
            clearButton.textContent = 'Clear';
            clearButton.id = 'edbtn__clear';
            clearButton.type = 'button';
            clearButton.classList.add('clear-button');

            clearButton.addEventListener('click', async function() {
                const outputDiv = document.getElementById('compileResult');
                if (outputDiv) {
                    outputDiv.innerHTML = '';
                    outputDiv.style.backgroundColor = '';
                }

                try {
                    const response = await fetch(DOKU_BASE + "lib/exe/ajax.php?call=clear_temp_files", {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/x-www-form-urlencoded"
                        }
                    });

                    const data = await response.json();
                    if (data.success) {
                        console.log(data.message);
                    } else {
                        console.error("Failed to clear temporary files:", data.message);
                    }
                } catch (error) {
                    console.error("Error clearing temporary files:", error);
                }

                clearButton.style.display = 'none';
                miz2prelButton.style.display = 'inline-block';
            });

            miz2prelButton.addEventListener('click', async function() {
                const editor = document.getElementById('wiki__text');
                if (!editor) {
                    alert('Editor not found');
                    return;
                }

                const pageContent = editor.value;
                const editBar = document.getElementById('wiki__editbar');
                let outputDiv = document.getElementById('compileResult');
                if (!outputDiv) {
                    outputDiv = document.createElement('div');
                    outputDiv.id = 'compileResult';
                }

                if (editBar) {
                    editBar.parentNode.insertBefore(outputDiv, editBar.nextSibling);
                }

                // ▼ Spinnerを追加
                const spinner = document.createElement('div');
                spinner.className = 'loading-spinner';
                spinner.innerHTML = 'Loading...';
                miz2prelButton.parentNode.insertBefore(spinner, miz2prelButton.nextSibling);

                try {
                    const response = await fetch(DOKU_BASE + 'lib/exe/ajax.php?call=source_compile', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/x-www-form-urlencoded'
                        },
                        body: new URLSearchParams({content: pageContent, id: JSINFO.id, sectok: JSINFO.sectok})
                    });

                    const data = await response.json();

                    if (data.success) {
                        const eventSource = new EventSource(DOKU_BASE + 'lib/exe/ajax.php?call=source_sse');

                        eventSource.onmessage = function(event) {
                            outputDiv.innerHTML += event.data + '<br>';
                        };

                        eventSource.addEventListener('compileErrors', function(event) {
                            try {
                                const errors = JSON.parse(event.data);
                                let errorContent = '';
                                errors.forEach(function(error) {
                                    const { line, column, message } = error;
                                    errorContent += `❌ ${message} (Ln: ${line}, Col: ${column})<br>`;
                                });
                                outputDiv.innerHTML += errorContent;
                                outputDiv.style.backgroundColor = '#fcc';
                            } catch (e) {
                                console.error('Failed to parse error data:', e);
                            }
                        });

                        eventSource.addEventListener('end', function(event) {
                            outputDiv.innerHTML += "Compilation complete<br>";
                            if (!outputDiv.innerHTML.includes('❌')) {
                                outputDiv.style.backgroundColor = '#ccffcc';
                            }
                            eventSource.close();

                            // ▼ Spinnerを削除（コンパイル完了後）
                            spinner.remove();
                        });

                        eventSource.onerror = function(event) {
                            console.error('EventSource failed:', event);
                            eventSource.close();

                            // ▼ Spinnerを削除（エラー発生時）
                            spinner.remove();
                        };

                        miz2prelButton.style.display = 'none';
                        clearButton.style.display = 'inline-block';
                    } else {
                        outputDiv.innerHTML = 'Error: ' + data.message;
                        outputDiv.style.backgroundColor = '#fcc';
                        miz2prelButton.style.display = 'none';
                        clearButton.style.display = 'inline-block';

                        // ▼ Spinnerを削除（サーバーレスポンスエラー時）
                        spinner.remove();
                    }
                } catch (error) {
                    console.error('Error:', error);
                    outputDiv.innerHTML = 'Error: ' + error;
                    outputDiv.style.backgroundColor = '#fcc';

                    // ▼ Spinnerを削除（キャッチ時）
                    spinner.remove();
                }
            });

            editButtons.appendChild(miz2prelButton);
            editButtons.appendChild(clearButton);
        }
    }
});

// Store the vocabulary alongside its article, using DokuWiki's versioned page source.
document.addEventListener('DOMContentLoaded', () => {
    const editor = document.getElementById('wiki__text');
    const bar = document.querySelector('.editButtons');
    if (!editor || !bar) return;
    const article = editor.value.match(/<mizar\s+([a-z0-9_]{1,8})(?:\.miz)?\s*>/i);
    if (!article) return;
    const name = article[1].toLowerCase();
    const block = new RegExp('^<code text ' + name + '\\.voc>[ \\t]*\\r?\\n([\\s\\S]*?)^</code>[ \\t]*\\r?$', 'im');
    const panel = document.createElement('details');
    const header = document.createElement('summary');
    header.textContent = name + '.voc を貼り付け';
    const input = document.createElement('textarea');
    input.rows = 8;
    input.style.width = '100%';
    input.setAttribute('aria-label', name + '.voc の内容');
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.voc,text/plain';
    file.onchange = async () => {
        if (file.files.length) input.value = await file.files[0].text();
    };
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.textContent = '本文に反映';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    panel.ontoggle = () => {
        if (panel.open && !input.value) input.value = (editor.value.match(block) || [])[1] || '';
    };
    apply.onclick = () => {
        if (!input.value.trim() || /^<\/code>/im.test(input.value)) {
            status.textContent = '語彙ファイルの内容を確認してください。';
            return;
        }
        const snippet = '<code text ' + name + '.voc>\n' + input.value.trimEnd() + '\n</code>';
        editor.value = block.test(editor.value)
            ? editor.value.replace(block, () => snippet)
            : editor.value.trimEnd() + '\n\n' + snippet + '\n';
        editor.dispatchEvent(new Event('input', {bubbles: true}));
        status.textContent = '反映しました。ページを保存して Compile を押してください。';
    };
    panel.append(header, input, file, apply, status);
    bar.before(panel);
});
