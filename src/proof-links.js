// SPDX-License-Identifier: GPL-2.0-or-later
// Resolve links against the same documents used by the verifier.
export function installProofLinks(order, editors, ui, highlight) {
    const links = 'a[href^="#mizar-"]';
    let active = null;
    let messageTimer;

    // Resolve against the current text, not the originally rendered line numbers.
    // Stop at the matching end of the named proof, even with nested proofs.
    function labelLine(source, start, label) {
        const words = /@?[A-Za-z_][A-Za-z_0-9']*|;/g;
        words.lastIndex = start;
        let token, depth = 0, match = null;
        while ((token = words.exec(source))) {
            const word = token[0];
            if (/^(theorem|registration|definition|notation|scheme|begin|cluster)$/.test(word)) return null;
            if (!depth && /^(;|by|from|end)$/.test(word)) return null;
            if (word === 'proof' || word === '@proof') depth++;
            else if (depth && /^(now|hereby|case|suppose)$/.test(word)) depth++;
            else if (word === 'end') {
                if (--depth === 0) return match;
            }
            else if (depth && word === label && /^\s*:/.test(source.slice(words.lastIndex))) {
                // Exclude external article citations such as 'by X:1'.
                const before = source.slice(source.lastIndexOf('\n', token.index) + 1, token.index);
                if (!/^\s*(?:(?:assume|that|suppose|case|thus|hence|then|and|given)\s+)*$/.test(before)) continue;
                if (match !== null) return null;
                match = token.index;
            }
        }
        return null;
    }

    function proofPosition(source, start, spec) {
        const tokens = /@?[A-Za-z_][A-Za-z_0-9']*|;/g;
        tokens.lastIndex = start;
        let depth = 0, hit = null, m;
        while ((m = tokens.exec(source))) {
            const word = m[0];
            if (/^(theorem|registration|definition|notation|scheme|begin|cluster)$/.test(word)) return null;
            if (!depth && /^(;|by|from|end)$/.test(word)) return null;
            if (/^@?proof$/.test(word) || (depth && /^(now|hereby|case|suppose)$/.test(word))) depth++;
            else if (word === 'end') {
                if (--depth === 0) return hit;
            } else if (depth === 1) {
                if (spec === 'conclusion' && (word === 'thus' || word === 'hence')) hit = m.index;
                if (spec.startsWith('bind-') && (word === 'reconsider' || word === 'set')) {
                    const assignment = /^\s+(\w+)\s*=/.exec(source.slice(tokens.lastIndex));
                    if (assignment && assignment[1] === spec.slice(5)) {
                        if (hit !== null) return null;
                        hit = m.index;
                    }
                }
            }
        }
        return null;
    }

    // EQnOfm points into a named statement, not into the proof below it.
    // A changed number of equality signs invalidates the link.
    function statementPosition(source, start, spec) {
        const stop = /@?\b(?:proof|theorem|definition|registration|end|by|from)\b|;/g;
        stop.lastIndex = start;
        const end = stop.exec(source);
        if (!end || /^(theorem|definition|registration|end)$/.test(end[0])) return null;
        const ids = Array.from(source.slice(start, end.index).matchAll(/(?<![<>=/])=(?![>=])/g));
        const [n, total] = spec.slice(2).split('of').map(Number);
        return ids.length === total && n >= 1 && n <= total ? start + ids[n - 1].index : null;
    }

    function resolve(key) {
        const hits = [];
        let line = 0;
        for (const id of order) {
            const editor = editors[id];
            const doc = editor.state.doc;
            const source = doc.toString().replace(/::[^\n]*/g, s => ' '.repeat(s.length));
            const found = pos => {
                if (pos === null) { hits.push(null); return; }
                const row = doc.lineAt(pos);
                hits.push({editor, row, number: line + row.number});
            };
            // Optional, author-assigned markers for lines without a Mizar label.
            if (key.startsWith('at-')) {
                const raw = doc.toString();
                for (const m of raw.matchAll(/::[^\n]*/g)) {
                    const tag = /^::\s*@step\s+([A-Za-z][A-Za-z0-9_]*)\s*$/.exec(m[0]);
                    if (tag && 'at-' + tag[1] === key) {
                        const prefix = raw.slice(doc.lineAt(m.index).from, m.index);
                        found(prefix.trim() ? m.index : null);
                    }
                }
                line += doc.lines;
                continue;
            }
            const declaration = (m, name, isTheorem) => {
                if (key === name) found(m.index);
                if (!key.startsWith(name + '-')) return;
                const spec = key.slice(name.length + 1);
                const start = m.index + m[0].length;
                if (/^EQ\d+of\d+$/.test(spec)) found(statementPosition(source, start, spec));
                else if (isTheorem && (spec === 'conclusion' || spec.startsWith('bind-'))) {
                    found(proofPosition(source, start, spec));
                }
                else if (isTheorem) found(labelLine(source, start, spec));
            };
            for (const m of source.matchAll(/\btheorem\s+([A-Za-z_][A-Za-z_0-9']*)\s*:/g)) {
                declaration(m, m[1], true);
            }
            for (const m of source.matchAll(/\b(?:means|equals)\s*:([A-Za-z_][A-Za-z_0-9']*):/g)) {
                declaration(m, m[1], false);
            }
            for (const m of source.matchAll(/\bcluster\s+(\w+)\s*->\s*([\w -]+)\s*;/g)) {
                const base = 'cluster-' + m[1] + '-' + m[2].trim().replace(/\s+/g, '-');
                if (key === base) found(m.index);
                if (key.startsWith(base + '-') && /^[A-Za-z_]\w*$/.test(key.slice(base.length + 1))) {
                    found(labelLine(source, m.index + m[0].length, key.slice(base.length + 1)));
                }
            }
            for (const m of source.matchAll(/\bstruct\s+(?:\([^)]*\)\s*)?(\w+)/g)) {
                if (key === 'struct-' + m[1]) found(m.index);
            }
            if (key === 'environ') {
                for (const m of source.matchAll(/^\s*environ\b/gm)) found(m.index + m[0].length - 7);
            }
            line += doc.lines;
        }
        return hits.length === 1 ? hits[0] : null;
    }

    function announce(text) {
        let message = document.querySelector('.mizar-proof-message');
        if (!message) {
            message = document.createElement('div');
            message.className = 'mizar-proof-message';
            message.setAttribute('role', 'status');
            document.body.appendChild(message);
        }
        message.textContent = text;
        clearTimeout(messageTimer);
        messageTimer = setTimeout(() => message.remove(), 5000);
    }

    function clearTarget() {
        if (!active) return;
        highlight(active.editor, null);
        active.back.remove();
        active = null;
    }

    function returnToFormula() {
        const origin = active.origin;
        clearTarget();
        if (!origin.isConnected) return;
        origin.focus({preventScroll: true});
        origin.scrollIntoView({block: 'center', inline: 'nearest'});
    }

    function jump(origin, key) {
        const info = resolve(key);
        clearTarget();
        clearTimeout(messageTimer);
        const prior = document.querySelector('.mizar-proof-message');
        if (prior) prior.remove();
        if (!info) {
            announce(key + ui(' — No unique target in the current article.',
                ' の参照先を一つに特定できません。現在のコードを確認してください。'));
            return;
        }
        const {editor, row, number} = info;

        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'mizar-proof-return';
        const details = document.createElement('span');
        details.textContent = ui('Line ' + number, number + '行');
        back.append(details, ui('↩︎ Back to formula', '↩︎ 数式に戻る'));
        back.setAttribute('aria-label', key + ui(', line ' + number + ', back to formula',
            '、' + number + '行、数式に戻る'));
        back.addEventListener('click', returnToFormula);
        document.body.appendChild(back);
        active = {editor, origin, back};
        highlight(editor, row);
        back.focus({preventScroll: true});
    }

    function activate(event) {
        if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (event.type === 'keydown' && (event.repeat || (event.key !== 'Enter' && event.key !== ' '))) return;
        const a = event.target.closest && event.target.closest(links);
        if (!a || document.getElementById(a.getAttribute('href').slice(1))) return;
        const key = a.getAttribute('href').slice(7);
        if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) return;
        event.preventDefault();
        if (event.type === 'keydown') event.stopPropagation();
        jump(a, key);
    }

    document.addEventListener('click', activate);
    document.addEventListener('keydown', activate, true);
    // MathJax renders after page load. Delegated handlers also work after re-typesetting.
    function describe() {
        document.querySelectorAll(links).forEach(a => {
            if (document.getElementById(a.getAttribute('href').slice(1))) return;
            const key = a.getAttribute('href').slice(7);
            const name = key.replace(/^at-/, '').replace(/^cluster-[^-]+-/, '').replace(/-EQ(\d+)of\d+$/, (_, n) => ui(' · equality ', ' の等号 ') + n);
            const text = ui('Show Mizar source for ', 'Mizar コードへ移動　') + name;
            a.setAttribute('title', text);
            a.setAttribute('aria-label', text);
        });
    }
    describe();
    if (window.MathJax && window.MathJax.Hub && window.MathJax.Hub.Queue) window.MathJax.Hub.Queue(describe);
    else if (window.MathJax && window.MathJax.startup && window.MathJax.startup.promise) {
        window.MathJax.startup.promise.then(describe);
    }
    return clearTarget;
}
