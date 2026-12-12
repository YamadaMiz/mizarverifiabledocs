// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (Source View Script)

"use strict";
window.mizarUiText = function(en, ja) {
    return /^ja(?:-|$)/i.test(document.documentElement.lang) ? ja : en;
};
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
            clearButton.textContent = window.mizarUiText('Clear', 'クリア');
            clearButton.id = 'edbtn__clear';
            clearButton.type = 'button';
            clearButton.classList.add('clear-button');

            clearButton.addEventListener('click', async function() {
                const outputDiv = document.getElementById('compileResult');
                if (outputDiv) {
                    outputDiv.innerHTML = '';
                    outputDiv.style.backgroundColor = '';
                }

                clearButton.style.display = 'none';
                miz2prelButton.style.display = 'inline-block';
            });

            miz2prelButton.addEventListener('click', async function() {
                const editor = document.getElementById('wiki__text');
                if (!editor) {
                    alert(window.mizarUiText('Editor not found', 'エディターが見つかりません'));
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

                miz2prelButton.disabled = true;
                await window.runMizarCheck('source', pageContent, outputDiv,
                    () => editor.value === pageContent);
                spinner.remove();
                miz2prelButton.disabled = false;
                miz2prelButton.style.display = 'none';
                clearButton.style.display = 'inline-block';
                editor.addEventListener('input', function() {
                    clearButton.click();
                }, {once: true});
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
    header.textContent = window.mizarUiText('Paste ' + name + '.voc', name + '.voc を貼り付け');
    const input = document.createElement('textarea');
    input.rows = 8;
    input.style.width = '100%';
    input.setAttribute('aria-label', window.mizarUiText(name + '.voc contents', name + '.voc の内容'));
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.voc,text/plain';
    file.onchange = async () => {
        if (file.files.length) input.value = await file.files[0].text();
    };
    const apply = document.createElement('button');
    apply.type = 'button';
    apply.textContent = window.mizarUiText('Apply to page', '本文に反映');
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    panel.ontoggle = () => {
        if (panel.open && !input.value) input.value = (editor.value.match(block) || [])[1] || '';
    };
    apply.onclick = () => {
        if (!input.value.trim() || /^<\/code>/im.test(input.value)) {
            status.textContent = window.mizarUiText('Check the vocabulary file contents.', '語彙ファイルの内容を確認してください。');
            return;
        }
        const snippet = '<code text ' + name + '.voc>\n' + input.value.trimEnd() + '\n</code>';
        editor.value = block.test(editor.value)
            ? editor.value.replace(block, () => snippet)
            : editor.value.trimEnd() + '\n\n' + snippet + '\n';
        editor.dispatchEvent(new Event('input', {bubbles: true}));
        status.textContent = window.mizarUiText('Applied. Save the page, then click Compile.', '反映しました。ページを保存して「検証」を押してください。');
    };
    panel.append(header, input, file, apply, status);
    bar.before(panel);
});


// A partial stream, a failed request or a stale result can never signal success.
window.runMizarCheck = async function(kind, content, panel, current, mark) {
    const base = DOKU_BASE + 'lib/exe/ajax.php?call=' + kind;
    const status = document.createElement('strong');
    status.setAttribute('role', 'status');
    status.textContent = window.mizarUiText('Running…', '実行中…');
    panel.textContent = '';
    panel.style.backgroundColor = '#eee';
    panel.append(status, document.createElement('br'));
    const log = function(line) { panel.append(line, document.createElement('br')); };
    let failed = false;
    let stream;
    try {
        const body = new URLSearchParams({content: content, id: JSINFO.id,
            sectok: JSINFO.sectok || ''});
        const response = await fetch(base + '_compile', {method: 'POST', body: body});
        const job = await response.json();
        if (!response.ok || !job.success || !job.data || !job.data.ticket)
            throw new Error(job.message || window.mizarUiText('Request failed', '要求に失敗しました'));
        const ok = await new Promise(function(resolve, reject) {
            stream = new EventSource(base + '_sse&ticket=' + encodeURIComponent(job.data.ticket));
            stream.onmessage = function(event) { log(event.data); };
            stream.onerror = function() { reject(new Error(window.mizarUiText('Connection interrupted', '通信が切断されました'))); };
            stream.addEventListener('compileErrors', function(event) {
                failed = true;
                try {
                    JSON.parse(event.data).forEach(function(error) {
                        const label = '[Ln ' + error.line + ', Col ' + error.column + ']';
                        const link = document.createElement('a');
                        link.textContent = label;
                        panel.append('❌ ' + error.message + ' ');
                        if (mark && current()) mark(error, link);
                        log(link);
                    });
                } catch (err) { reject(err); }
            });
            stream.addEventListener('end', function(event) {
                try { resolve(JSON.parse(event.data).success === true && !failed); }
                catch (err) { reject(err); }
            });
        });
        if (!current()) {
            status.textContent = window.mizarUiText('Text changed. Run again.', '本文が変更されました。再実行してください。');
            return;
        }
        status.textContent = ok ? (kind === 'source' ? window.mizarUiText('miz2prel completed', 'miz2prel 完了') : window.mizarUiText('Verified', '検証済み')) : window.mizarUiText('Verification failed', '検証失敗');
        panel.style.backgroundColor = ok ? '#ccffcc' : '#fcc';
    } catch (err) {
        status.textContent = window.mizarUiText('Verification incomplete', '検証未完了');
        log(err.message);
        panel.style.backgroundColor = '#fcc';
    } finally {
        if (stream) stream.close();
    }
};
