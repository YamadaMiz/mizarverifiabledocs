// SPDX-License-Identifier: GPL-2.0-or-later
// SPDX-FileCopyrightText: 2024-2025 Yamada, M.
// DokuWiki Plugin Mizar Verifiable Docs (Source View Script)

"use strict";
window.mizarIsJapanese = function() {
    return /^ja(?:-|$)/i.test(document.documentElement.lang);
};
window.mizarUiText = function(en, ja) {
    return window.mizarIsJapanese() ? ja : en;
};

// DokuWiki keeps text outside an edited section in prefix/suffix. A full
// page has only the trailing dot in prefix, including after Preview.
function mizarFullEdit(form) {
    const editor = form.querySelector('#wiki__text');
    const prefix = form.elements.namedItem('prefix');
    const suffix = form.elements.namedItem('suffix');
    return editor && !editor.readOnly && !editor.disabled &&
        !form.elements.namedItem('hid') && !form.elements.namedItem('codeblockOffset') &&
        (!prefix || !prefix.value || prefix.value === '.') && (!suffix || !suffix.value);
}

document.addEventListener('DOMContentLoaded', function() {
    const editButtons = document.querySelector('#dw__editform .editButtons');
    if (editButtons && !document.getElementById('edbtn__miz2prel')) {
        if (mizarFullEdit(editButtons.closest('form'))) {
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
                spinner.textContent = window.mizarUiText('Loading…', '読み込み中…');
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
    file.setAttribute('aria-label', window.mizarUiText('Choose a .voc file', '.voc ファイルを選択'));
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
        status.textContent = window.mizarUiText('Applied. Save the page, then click Verify All.', '反映しました。ページを保存して「記事全体を検証」を押してください。');
    };
    panel.append(header, input, file, apply, status);
    bar.before(panel);
});


// Translate only plugin messages from the existing JSON/SSE protocol.
// Native compiler messages and the original log must remain verbatim.
window.mizarServerMessage = function(message, fallback) {
    if (!message || typeof message !== 'string') return fallback;
    if (!window.mizarIsJapanese()) return message;
    const messages = {
        'Cannot check request rate': 'リクエスト数を確認できません。',
        'Cannot read request rate': 'リクエスト数を読み込めません。',
        'Cannot store request rate': 'リクエスト数を保存できません。',
        'Too many requests': 'リクエストの上限に達しました。しばらくしてから再実行してください。',
        'Cannot start process': '外部プログラムを起動できません。',
        'Cannot read Mizar log': 'Mizarの実行ログを読み込めません。',
        'Cannot start the resource launcher': '負荷制限用のプログラムを起動できません。',
        'Memory allocation failed': 'メモリを確保できません。',
        'Cannot create Mizar work directory': 'Mizarの作業ディレクトリを作成できません。',
        'Cannot save vocabulary': '語彙ファイルを保存できません。',
        'Cannot create ZIP file': 'ZIPファイルを作成できませんでした。',
        'Page version unavailable. Reload the page.': '表示中の版を取得できません。ページを再読み込みしてください。',
        'Mizar content not found': 'Mizarのコードブロックが見つかりません。',
        'Page edit permission required': 'このページの編集権限が必要です。',
        'Page read permission required': 'このページの閲覧権限が必要です。',
        'Empty Mizar article': 'Mizar記事が空です。',
        'Too many pending requests': '処理待ちのリクエストが多すぎます。しばらくしてから再実行してください。',
        'Request expired. Please retry.': 'リクエストの有効期限が切れました。再実行してください。',
        'Empty content': 'コードが空です。',
        'Cannot create graph workspace': 'グラフ用の作業ディレクトリを作成できません。',
        'Cannot write graph input': 'グラフの入力ファイルを書き込めません。',
        'Graph unavailable': 'グラフを生成できませんでした。',
        'Cannot open Mizar lock file': 'Mizarのロックファイルを開けません。',
        'Connection closed': '通信が切断されました。',
        'Cannot reserve queue position': '順番待ちに登録できません。',
        'Queue wait limit reached': '待ち時間の上限に達しました。再実行してください。',
        'Verification time limit reached': '検証時間の上限に達しました。',
        'Cannot copy local Mizar library': 'ローカルのMizarライブラリをコピーできません。',
        'Empty Mizar export': 'Mizarの出力ファイルが空です。',
        'Cannot stage Mizar exports': 'Mizarの出力ファイルを一時保存できません。',
        'No Mizar exports were produced': 'Mizarの出力ファイルが生成されませんでした。',
        'Cannot back up local export': '既存の出力ファイルをバックアップできません。',
        'Cannot install local export': '出力ファイルをローカルのライブラリに登録できません。',
        'Cannot create private workspace': '検証用の作業ディレクトリを作成できません。',
        'Cannot write Mizar article': 'Mizar記事を書き込めません。',
        'Cannot reset diagnostic file': '診断ファイルを初期化できません。',
        'Missing verifier diagnostic file': 'verifierの診断ファイルが見つかりません。',
        'Cannot read diagnostic file': '診断ファイルを読み込めません。',
        'Unrecognized Mizar diagnostics': 'Mizarの診断結果を読み取れません。'
    };
    if (Object.prototype.hasOwnProperty.call(messages, message)) return messages[message];
    let match = /^Invalid or duplicate vocabulary: ([a-z0-9_]+)$/i.exec(message);
    if (match) return match[1] + '.voc の内容が不正か、同名の語彙が重複しています。';
    match = /^Invalid file name: '(.*)'\. Only letters, numbers, and underscores \(_\) are allowed\.$/.exec(message);
    if (match) return '記事名「' + match[1] + '」には半角英数字とアンダースコア（_）だけを使用してください。';
    match = /^File name mismatch in <mizar> tags: '(.*)' and '(.*)'$/.exec(message);
    if (match) return '<mizar> タグの記事名「' + match[1] + '」と「' + match[2] + '」が一致しません。';
    match = /^(makeenv|verifier|miz2prel) not found$/.exec(message);
    if (match) return match[1] + ' が見つかりません。Mizarの実行ファイルの設定を確認してください。';
    match = /^(makeenv|verifier|miz2prel) exited with status (-?\d+)$/.exec(message);
    if (match) return match[1] + ' が終了コード ' + match[2] + ' で終了しました。';
    return fallback;
};

// Shared by article, block, miz2prel and graph requests.
window.mizarLimitMessage = function(info) {
    if (!info) return '';
    const ui = window.mizarUiText;
    if (info.retryAfter) {
        const seconds = Number(info.retryAfter);
        return ui('Request limit reached. Retry in ' + seconds + (seconds === 1 ? ' second.' : ' seconds.'),
            'リクエストの上限に達しました。' + seconds + '秒後に再実行してください。');
    }
    const s = info.seconds;
    if (info.limit === 'wait') return ui('Queue wait exceeded ' + s + (s === 1 ? ' second.' : ' seconds.') + ' Please retry.',
        '待ち時間の上限（' + s + '秒）に達しました。再実行してください。');
    if (info.limit === 'runtime') return ui('Stopped after ' + s + (s === 1 ? ' second.' : ' seconds.'),
        '実行時間の上限（' + s + '秒）に達したため、処理を停止しました。');
    if (info.limit === 'memory') return ui('Memory allocation failed. Limit per process is ' + info.mib + ' MiB.',
        'メモリを確保できませんでした。1プロセスの上限は' + info.mib + ' MiBです。');
    if (info.limit === 'launcher') return ui('Cannot apply resource limits. Check the Python 3 setting and the server environment.',
        '負荷制限を適用できません。Python 3の設定とサーバー環境を確認してください。');
    return '';
};

// A partial stream, a failed request or a stale result can never signal success.
window.runMizarCheck = async function(kind, content, panel, current, mark, scope, temporary) {
    const base = DOKU_BASE + 'lib/exe/ajax.php?call=' + kind;
    const ui = window.mizarUiText;
    const toolbar = kind === 'view' ? document.querySelector('.hideAllContainer[data-mizar-version]') : null;
    const status = document.createElement('strong');
    status.setAttribute('role', 'status');
    const report = function(text) {
        status.textContent = scope ? scope + '　' + text : text;
    };
    const errors = document.createElement('div');
    errors.className = 'mizar-diagnostics';
    const details = document.createElement('details');
    details.className = 'mizar-log';
    const summary = document.createElement('summary');
    summary.textContent = ui('Run log', '実行ログ');
    const output = document.createElement('pre');
    details.append(summary, output);
    panel.textContent = '';
    panel.style.backgroundColor = '#eee';
    panel.append(status, errors, details);
    if (temporary) {
        const label = document.createElement('span');
        label.className = 'mizar-temporary';
        label.textContent = ui('Temporary edit', '一時編集版');
        panel.prepend(label, ' ');
    }
    // Keep the revision separate from the live status and Mizar/MML versions.
    const showRevision = function(date) {
        if (!date || !toolbar || panel.querySelector('.mizar-revision')) return;
        const row = document.createElement('div');
        row.className = 'mizar-revision';
        row.textContent = ui('Past revision (' + date + ')', '過去版（' + date + '）');
        status.after(row);
    };
    if (toolbar) showRevision(toolbar.dataset.mizarRevisionDate);
    report(ui('Verifying…', '検証中…'));
    const diagnostic = function(message, link) {
        const row = document.createElement('div');
        row.append(message);
        if (link) row.append(' ', link);
        errors.append(row);
    };
    const incomplete = function(message, raw) {
        report(ui('Verification incomplete', '検証未完了'));
        diagnostic(message);
        if (raw) output.append(raw + '\n');
        if (!output.textContent) details.remove();
        panel.style.backgroundColor = '#fcc';
    };
    let failed = false;
    let stream;
    try {
        // DokuWiki provides the edit token in the form even when JSINFO omits it.
        const tokenField = kind === 'source'
            ? document.querySelector('#dw__editform input[name="sectok"]') : null;
        const body = new URLSearchParams({content: content, id: JSINFO.id,
            sectok: (tokenField && tokenField.value) || JSINFO.sectok || ''});
        if (toolbar) body.set('version', toolbar.dataset.mizarVersion);
        const response = await fetch(base + '_compile', {method: 'POST', body: body});
        const job = await response.json();
        if (response.status === 429 && job.data && job.data.retryAfter) {
            report(ui('Verification incomplete', '検証未完了'));
            diagnostic(window.mizarLimitMessage(job.data));
            panel.style.backgroundColor = '#fff1c2';
            details.remove();
            return;
        }
        if (!response.ok || !job || !job.success || !job.data || !job.data.ticket) {
            const raw = job && job.message;
            incomplete(window.mizarServerMessage(raw, ui('Request failed.', 'リクエストに失敗しました。')), raw);
            return;
        }
        showRevision(job.data.revisionDate);
        const result = await new Promise(function(resolve, reject) {
            stream = new EventSource(base + '_sse&ticket=' + encodeURIComponent(job.data.ticket));
            stream.addEventListener('queued', function(event) {
                if (!current()) return;
                const position = Number(event.data);
                report(ui('Queued (position ' + position + ')', '順番待ち（' + position + '番目）'));
            });
            stream.addEventListener('running', function() {
                if (current()) report(ui('Verifying…', '検証中…'));
            });
            stream.onmessage = function(event) {
                output.append(event.data + '\n');
                if (/^ERROR:/.test(event.data)) {
                    failed = true;
                    diagnostic(window.mizarServerMessage(event.data.slice(6).trim(),
                        ui('See the run log for details.', '詳細は実行ログを確認してください。')));
                }
            };
            stream.onerror = function() { reject(new Error('Connection interrupted')); };
            stream.addEventListener('compileErrors', function(event) {
                failed = true;
                try {
                    JSON.parse(event.data).forEach(function(error) {
                        if (!error.message || error.message === 'Unknown error') {
                            error.message = ui('Unknown error', '不明なエラー') +
                                (error.code == null ? '' : ' (' + error.code + ')');
                        }
                        const label = ui('[Ln ' + error.line + ', Col ' + error.column + ']',
                            '[' + error.line + '行 ' + error.column + '列]');
                        const link = document.createElement('a');
                        link.textContent = label;
                        if (mark && current()) mark(error, link);
                        diagnostic(error.message, link);
                    });
                } catch (err) { reject(err); }
            });
            stream.addEventListener('end', function(event) {
                try { resolve(JSON.parse(event.data)); }
                catch (err) { reject(err); }
            });
        });
        if (!current()) {
            status.textContent = window.mizarUiText('Text changed. Run again.', '本文が変更されました。再実行してください。');
            return;
        }
        const ok = result.success === true && !failed;
        if (Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0) {
            const elapsed = document.createElement('span');
            elapsed.className = 'mizar-elapsed';
            const seconds = result.elapsedMs < 10 ? '<0.01' : (result.elapsedMs / 1000).toFixed(2);
            elapsed.textContent = ui('Elapsed ' + seconds + ' s', '所要時間 ' + seconds + ' 秒');
            elapsed.title = ui('Server processing time, excluding queue time', '順番待ちを除いたサーバーでの処理時間');
            status.after(' ', elapsed);
        }
        if (result.versions) {
            const versions = result.versions;
            const unknown = ui('unknown', '不明');
            const row = document.createElement('div');
            row.className = 'mizar-versions';
            row.dir = 'ltr';
            row.textContent = 'Mizar ' + (versions.mizar || unknown)
                + (versions.mizarFromIni ? ' (mml.ini)' : '')
                + ' ｜ MML ' + (versions.mml || unknown);
            errors.before(row);
        }
        if (result.limit) {
            report(ui('Verification incomplete', '検証未完了'));
            diagnostic(window.mizarLimitMessage(result));
            panel.style.backgroundColor = '#fff1c2';
            return;
        }
        const count = errors.childElementCount;
        const summaryText = count ? ui(' (' + count + (count === 1 ? ' error)' : ' errors)'),
            '（エラー' + count + '件）') : '';
        report(ok ? (kind === 'source' ? ui('miz2prel completed', 'miz2prel 完了') : ui('Verified', '検証済み'))
            : ui('Verification failed', '検証失敗') + summaryText);
        panel.style.backgroundColor = ok ? '#ccffcc' : '#fcc';
        return ok ? 'verified' : 'failed';
    } catch (err) {
        const message = err instanceof SyntaxError
            ? ui('Invalid server response.', 'サーバーからの応答を読み取れません。')
            : ui('Connection interrupted. Please retry.', '通信が切断されました。再実行してください。');
        incomplete(message, err.message);
    } finally {
        if (stream) stream.close();
    }
};
