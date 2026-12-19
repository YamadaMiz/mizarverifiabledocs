// SPDX-License-Identifier: GPL-2.0-or-later
// Status for WRAP statements. No extra verification requests or stored state.
const labels = {
    unverified: ['Unverified', '未検証'],
    verifying: ['Verifying…', '検証中…'],
    verified: ['Verified', '検証済み'],
    failed: ['Failed', '検証失敗'],
    modified: ['Modified', '変更あり'],
    incomplete: ['Incomplete', '検証未完了'],
    unbound: ['No matching code', '対応コードなし']
};

// One named theorem per block. Never let a deleted/renamed statement
// inherit a successful check of the remaining text.
function statement(doc) {
    const code = doc.toString().replace(/::[^\n]*/g, ' ').trim();
    const head = /^theorem\s+([A-Za-z_][\w']*)\s*:/.exec(code);
    if (!head || /\btheorem\b/.test(code.slice(head[0].length))) return null;
    const stop = /@?\b(?:proof|by|from)\b|;/.exec(code);
    if (!stop || stop[0] === '@proof') return null;
    return {name: head[1], text: code.slice(0, stop.index).trim().replace(/\s+/g, ' ')};
}

function bindBoxes(root, blocks) {
    const byNode = new Map(blocks.map(b => [b.node, b]));
    const items = [];
    let waiting;
    const selector = '.plugin_wrap.wrap_box,.mizarWrapper,h1,h2,h3,h4,h5,h6';
    for (const node of root.querySelectorAll(selector)) {
        if (node.matches('.plugin_wrap.wrap_box')) {
            waiting = null;
            const title = node.querySelector('strong');
            if (!title || !/^(?:(?:定理|補題|系)(?:$|[\s（(0-9：.])|(?:Theorem|Lemma|Corollary)\b)/i.test(title.textContent.trim())) continue;
            const badge = document.createElement('span');
            badge.className = 'mizar-proof-status';
            badge.setAttribute('role', 'note');
            title.after(badge);
            waiting = {node, badge};
            items.push(waiting);
            continue;
        }
        const block = byNode.get(node);
        if (waiting && block) {
            const claim = statement(block.initial);
            // Both pre- and post-MathJax markup contain the fragment IDs.
            // One box may also link to assumptions from other blocks.
            const refs = waiting.node.innerHTML.match(/#mizar-[A-Za-z0-9_-]+/g) || [];
            const matches = claim && (!refs.length || refs.some(ref => ref.slice(7).split('-')[0] === claim.name));
            if (matches) {
                waiting.block = block;
                waiting.claim = claim;
                waiting.badge.dataset.block = String(block.index + 1);
                waiting.badge.dataset.theorem = claim.name;
            }
        }
        // A heading, another box, or a non-theorem block ends the search.
        waiting = null;
    }
    return items;
}

export function installProofStatus(toolbar, order, editors, modified, ui) {
    const blocks = order.map((id, index) => {
        const editor = editors[id];
        return {id, index, editor, node: editor.dom.closest('.mizarWrapper'), initial: editor.state.doc};
    });
    const root = blocks[0].node.closest('.page') || document;
    const items = bindBoxes(root, blocks);
    if (!items.length) return;
    const jobs = new Set();
    let serial = 0;

    function render() {
        const first = blocks.findIndex(b => modified.has(b.id));
        const revision = toolbar.dataset.mizarRevisionDate;
        for (const item of items) {
            const {badge, block, claim} = item;
            let state = 'unbound', temporary = false, detail = '', past = !!revision;
            if (block) {
                const n = block.index + 1;
                let result = item.result;
                for (const job of jobs) {
                    if (job.end >= block.index && (!result || result.serial < job.serial)) result = job;
                }
                const affected = first !== -1 && first <= block.index;
                const mismatch = modified.has(block.id) && statement(block.editor.state.doc)?.text !== claim.text;
                state = result?.state || (modified.has(block.id) ? 'modified' : 'unverified');
                if (mismatch && state === 'verified') state = 'modified';
                temporary = affected && !['modified', 'unverified'].includes(state);
                past = past || !!result?.past;
                detail = ui('Mizar code through block ' + n, '第' + n + 'ブロックまでの Mizar コード')
                    + ' (' + claim.name + ')';
                if (result?.line) detail += ui(' · line ' + result.line, '　' + result.line + '行目');
                if (mismatch) detail += ui(' · Original statement changed or missing', '　定理の主張が変更または削除されています。');
                else if (affected && state === 'unverified') detail += ui(' · Earlier code changed', '　前のブロックに変更があります。');
                else if (state === 'incomplete') detail += ui(' · No conclusive result for this block', '　このブロックの検証結果を確定できません。');
            }
            const text = (past ? ui('Past revision · ', '過去版・') : '')
                + (temporary ? ui('Temporary · ', '一時編集版・') : '') + ui(...labels[state]);
            const description = [detail, text, revision].filter(Boolean).join('　');
            if (badge.title === description) continue;
            badge.dataset.state = state;
            badge.textContent = text;
            badge.title = description;
            badge.setAttribute('aria-label', description);
        }
    }

    // Only use results from the main article. The independent counterexample
    // and checks superseded by an edit must never change these badges.
    function complete(job, outcome) {
        if (!jobs.delete(job)) return;
        const past = !!job.panel.querySelector('.mizar-revision');
        const firstError = Math.min(...job.errors.keys());
        for (const item of items) {
            if (!item.block || item.block.index > job.end || item.result?.serial > job.serial) continue;
            const i = item.block.index;
            const line = job.errors.get(i);
            let state = 'incomplete';
            if (outcome === 'verified' && !job.errors.size) state = 'verified';
            else if (outcome === 'failed' && job.errors.size) {
                // A failed run proves no other theorem. Only mark the blocks
                // with diagnostics red; never mark the last block by default.
                if (i < firstError) continue;
                state = line ? 'failed' : (modified.has(item.block.id) ? 'modified' : 'unverified');
            }
            item.result = {serial: job.serial, state, line, past};
        }
        render();
    }

    render();
    return {
        start(end, panel) {
            const job = {serial: ++serial, state: 'verifying', panel, end, errors: new Map()};
            jobs.add(job);
            render();
            return job;
        },
        mark(job, target, line) {
            if (!jobs.has(job) || !Number.isSafeInteger(line) || line < 1) return;
            const i = blocks.findIndex(b => b.editor === target);
            if (i >= 0 && i <= job.end && !job.errors.has(i)) job.errors.set(i, line);
        },
        invalidate(first) {
            for (const item of items) if (item.block?.index >= first) item.result = null;
            for (const job of jobs) if (job.end >= first) jobs.delete(job);
            render();
        },
        complete
    };
}
