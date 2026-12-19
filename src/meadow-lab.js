// SPDX-License-Identifier: GPL-2.0-or-later
// A separate finite-model exercise for the Meadow example. The displayed
// article, its editors, and its verification results are never changed here.
import {proof} from './meadow-counterexample.js';

const ja = /^ja(?:-|$)/i.test(document.documentElement.lang);
const msg = (j, e) => ja ? j : e;
const D = [0, 1];
const add = (x, y) => (x + y) % 2;
const mul = (x, y) => (x * y) % 2;

// Each predicate follows the corresponding definition in meadow.miz.
// Retain an actual failing assignment, even for the omitted condition.
function evaluate(table) {
    const i = x => table[x];
    const laws = [];
    function law(id, name, formula, arity, predicate) {
        let tuples = [[]];
        for (let k = 0; k < arity; ++k) tuples = tuples.flatMap(t => D.map(x => t.concat(x)));
        const failed = tuples.filter(t => !predicate(...t));
        laws.push({id, name, formula, count: tuples.length, failed, ok: !failed.length});
    }
    law('DefAddAssoc', msg('加法の結合律', 'Additive associativity'), '(x + y) + z = x + (y + z)', 3,
        (x, y, z) => add(add(x,y),z) === add(x,add(y,z)));
    law('DefAddComm', msg('加法の交換律', 'Additive commutativity'), 'x + y = y + x', 2,
        (x, y) => add(x,y) === add(y,x));
    law('DefAddZero', msg('零元', 'Additive identity'), 'x + 0 = x', 1, x => add(x,0) === x);
    law('DefAddInv', msg('加法の逆元の存在', 'Additive inverses'), '∀x ∃y   x + y = 0', 1,
        x => D.some(y => add(x,y) === 0));
    law('DefMultAssoc', msg('乗法の結合律', 'Multiplicative associativity'), '(x · y) · z = x · (y · z)', 3,
        (x, y, z) => mul(mul(x,y),z) === mul(x,mul(y,z)));
    law('DefMultComm', msg('乗法の交換律', 'Multiplicative commutativity'), 'x · y = y · x', 2,
        (x, y) => mul(x,y) === mul(y,x));
    law('DefMultOne', msg('乗法の単位元', 'Multiplicative identity'), 'x · 1 = x', 1, x => mul(x,1) === x);
    law('DefDistrib', msg('左分配法則', 'Left distributivity'), 'x · (y + z) = x · y + x · z', 3,
        (x, y, z) => mul(x,add(y,z)) === add(mul(x,y),mul(x,z)));
    law('DefInvInv', msg('対合性', 'Involution'), 'i(i(x)) = x', 1, x => i(i(x)) === x);
    law('DefInvMult', msg('積の逆元', 'Inverse of a product'), 'i(x · y) = i(x) · i(y)', 2,
        (x, y) => i(mul(x,y)) === mul(i(x),i(y)));
    law('DefInvNeg', msg('逆元演算と符号反転', 'Inverse and negation'), 'x + y = 0 ⇒ i(x) + i(y) = 0', 2,
        (x, y) => add(x,y) !== 0 || add(i(x),i(y)) === 0);
    law('DefRil', 'Ril', 'x · (x · i(x)) = x', 1, x => mul(x,mul(x,i(x))) === x);
    return laws;
}

const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = 'mf2-' + cls;
    if (text != null) e.textContent = text;
    return e;
};
function button(cls, text) {
    const b = make('button', cls, text);
    b.type = 'button';
    return b;
}
function selector(x, row) {
    const label = make('label', 'map');
    const field = make('select', 'value');
    field.setAttribute('aria-label', msg('逆元演算の値 ', 'Value of the inverse operation ') + 'i(' + x + ')');
    field.autocomplete = 'off';
    for (const value of D) field.add(new Option(String(value), String(value), x === value, x === value));
    label.append(make('span', 'math', 'i(' + x + ') ='), field);
    row.append(label);
    return field;
}
function listLaws(list, laws, required) {
    const rows = document.createDocumentFragment();
    for (const law of laws) {
        const row = make('li', 'law');
        const omitted = !required && law.id === 'DefInvInv';
        row.dataset.law = law.id;
        row.dataset.pass = String(law.ok);
        row.dataset.required = String(!omitted);
        const name = make('div', 'law-name', law.name);
        if (omitted) name.append(make('small', 'omit', msg('仮定から除外', 'Not required')));
        const formula = make('div', 'math', law.formula);
        const status = make('span', 'pass', law.ok ? msg('成立', 'Holds') : msg('不成立', 'Fails'));
        row.append(name, status, formula);
        for (const tuple of law.failed) {
            const values = tuple.map((v, n) => 'xyz'[n] + ' = ' + v).join(', ');
            row.append(make('span', 'witness', values));
        }
        rows.append(row);
    }
    list.replaceChildren(rows);
}

function prover(parent) {
    const area = make('div', 'formal');
    const run = button('run', msg('反例をMizarで検証', 'Verify the counterexample in Mizar'));
    const code = make('details', 'source');
    const head = make('summary', '', msg('反例のMizarコード', 'Mizar source for the counterexample'));
    const pre = make('pre', 'code');
    pre.tabIndex = 0;
    const nav = make('div', 'nav');
    const hint = make('div', 'hint');
    const stops = [
        [msg('主張', 'Claim'), 'theorem InvZeroCounterexample:', msg('対合性以外の11条件を満たし、零の逆元が零でない2元の構造を作る。', 'Construct a two-element structure satisfying the other 11 conditions with i(0) ≠ 0.')],
        [msg('演算表', 'Tables'), 'AT: a.(o,o)', msg('o は 0、e は 1。C で i を定数 1 とし、AT と MT で和と積をそれぞれ4通り計算する。', 'Here o means 0 and e means 1. C fixes i at 1. AT and MT give the addition and multiplication tables.')],
        ['Ril', 'thus M is meadow-ril', msg('i(x) = 1 なので、0 · (0 · 1) = 0、1 · (1 · 1) = 1。どちらの元でも Ril が成り立つ。', 'Since i(x) = 1, we have 0 · (0 · 1) = 0 and 1 · (1 · 1) = 1.')],
        [msg('対合性の否定', 'Involution fails'), 'thus not M is meadow-involutive', msg('i(i(0)) = i(1) = 1 ≠ 0 なので、対合性が破れる。最後に i(0) ≠ 0 を示す。', 'Involution fails because i(i(0)) = i(1) = 1 ≠ 0. The last step proves i(0) ≠ 0.')]
    ];
    function move(index) {
        loadSource();
        const line = Array.from(pre.children).find(e => e.textContent.trimStart().startsWith(stops[index][1]));
        if (!line) return;
        Array.from(nav.children).forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === index)));
        hint.textContent = stops[index][2];
        pre.querySelectorAll('.mf2-mark').forEach(e => e.classList.remove('mf2-mark'));
        line.classList.add('mf2-mark');
        pre.scrollLeft = 0;
        pre.scrollTop += line.getBoundingClientRect().top - pre.getBoundingClientRect().top - 46;
    }
    stops.forEach(([name], index) => {
        const go = button('go', name);
        go.addEventListener('click', () => move(index));
        nav.append(go);
    });
    code.append(head, nav, hint, pre);
    const panel = make('div', 'output');
    panel.hidden = true;
    const row = make('div', 'formal-row');
    row.append(run, make('span', 'note', msg('本文とは別に反例を検証します。', 'This checks a separate proof of this example.')));
    area.append(row, panel, code);
    parent.append(area);
    let generation = 0;
    let busy = false;
    function loadSource() {
        if (pre.childElementCount) return;
        const lines = document.createDocumentFragment();
        const source = proof.trimEnd().split('\n');
        source.forEach((line, n) => {
            const node = make('span', 'line', line + (n < source.length-1 ? '\n' : ''));
            node.dataset.number = String(n + 1);
            lines.append(node);
        });
        pre.append(lines);
    }
    code.addEventListener('toggle', () => { if (code.open && !pre.querySelector('.mf2-mark')) move(0); });
    function clear() {
        ++generation;
        panel.hidden = true;
        panel.replaceChildren();
        code.open = false;
        pre.querySelectorAll('.mf2-mark').forEach(e => e.classList.remove('mf2-mark'));
    }
    run.addEventListener('click', async () => {
        if (busy || area.hidden || !proof) return;
        busy = true;
        run.disabled = true;
        const id = ++generation;
        const current = () => id === generation && area.isConnected && !area.hidden;
        const result = make('div', 'receipt');
        panel.replaceChildren(result);
        panel.hidden = false;
        const mark = (err, link) => {
            const n = Number(err.line);
            if (!Number.isSafeInteger(n) || n < 1) return;
            link.href = '#';
            link.addEventListener('click', event => {
                event.preventDefault();
                if (!current()) return;
                loadSource();
                const line = pre.children[n-1];
                if (!line) return;
                code.open = true;
                Array.from(nav.children).forEach(btn => btn.setAttribute('aria-pressed', 'false'));
                hint.textContent = err.message || '';
                pre.querySelectorAll('.mf2-mark').forEach(e => e.classList.remove('mf2-mark'));
                line.classList.add('mf2-mark');
                line.scrollIntoView({block:'center', inline:'nearest'});
            });
        };
        try {
            await window.runMizarCheck('view', proof, result, current, mark,
                msg('反例の証明', 'Counterexample proof'), false);
        } catch (err) {
            if (current()) result.textContent = msg('反例の検証未完了。再実行してください。', 'Verification incomplete. Try again.');
        } finally {
            busy = false;
            run.disabled = false;
        }
    });
    return active => { clear(); area.hidden = !active || !proof; };
}

function build() {
    const root = make('section', 'lab');
    root.id = 'meadow-invzero-lab';
    const top = make('div', 'top');
    const tag = make('span', 'tag', msg('2元の例で試す', 'Two-element model'));
    const reset = button('reset', msg('初期値に戻す', 'Reset example'));
    top.append(tag, reset);
    const title = make('div', 'title', msg('対合性を外しても 0⁻¹ = 0？', 'Does 0⁻¹ = 0 still follow without involution?'));
    title.id = 'meadow-invzero-question';
    root.setAttribute('aria-labelledby', title.id);
    const text = make('div', 'intro',msg('台集合は {0, 1} とし、和と積は 2 で割った余りとする。逆元演算 i の値を選んでみよう。',
        'Use addition and multiplication modulo 2 on {0, 1}. Choose the two values of the inverse operation i.'));
    const controls = make('div', 'controls');
    const assume = make('label', 'assume');
    const involution = make('input', 'check');
    involution.type = 'checkbox';
    involution.autocomplete = 'off';
    involution.defaultChecked = involution.checked = true;
    assume.append(involution, msg('対合性を仮定する', 'Assume involution'));
    controls.append(assume);
    const zero = selector(0, controls);
    const one = selector(1, controls);
    const preset = button('try', msg('反例を試す', 'Try the counterexample'));
    controls.append(preset);
    const result = make('div', 'result');
    const status = make('div', 'live');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    const heading = make('div', 'headline');
    const verdict = make('b', 'verdict');
    const count = make('span', 'count');
    heading.append(verdict, count);
    const reason = make('div', 'reason');
    const steps = make('div', 'steps');
    const jump = make('a', 'jump', msg('証明の A2 を見る', 'Go to A2 in the original proof'));
    jump.href = '#mizar-InvZero-A2';
    status.append(heading, reason, steps);
    result.append(status, jump);
    const showProof = prover(result);
    const details = make('details', 'checks');
    const summary = make('summary', '', msg('第1.5節の12条件を調べる', 'Inspect the 12 conditions in §1.5'));
    const list = make('ol', 'list');
    details.append(summary, make('div', 'note', msg('対合性を仮定しない場合も、比較のためにその成否を示す。不成立の条件には、すべての反例を併記する。',
        'All assignments are checked. Each failure lists the values that violate the condition.')), list);
    const note = make('div', 'foot', msg('条件の判定はブラウザーで行います。本文とその検証状態は変わりません。',
        'All cases are evaluated in this browser. The original article and its verification status stay unchanged.'));
    root.append(top, title, text, controls, result, details, note);

    function refresh() {
        const required = involution.checked;
        const table = [Number(zero.value), Number(one.value)];
        const t = table[0], it = table[t];
        const laws = evaluate(table);
        const selected = laws.filter(law => required || law.id !== 'DefInvInv');
        const failed = selected.filter(law => !law.ok);
        const counter = !failed.length && t !== 0;
        root.dataset.table = table.join('');
        root.dataset.involution = String(required);
        result.dataset.outcome = failed.length ? 'excluded' : counter ? 'counterexample' : 'example';
        count.textContent = msg('成立した条件 ', 'Assumptions met ') +
            (selected.length - failed.length) + ' / ' + selected.length;
        if (failed.length) {
            verdict.textContent = msg('仮定を満たさない', 'Assumptions not met');
            reason.textContent = failed.map(l => l.name).join(msg('、', ', ')) +
                msg('が成り立たないため、反例にはならない。', ' failed. This is not a counterexample.');
        } else if (counter) {
            verdict.textContent = msg('対合性を外すと結論は導けない', 'Counterexample to the weakened claim');
            reason.textContent = msg('対合性以外の11条件がすべて成り立っても、0⁻¹ = i(0) = 1 ≠ 0。', 'All 11 remaining conditions hold, yet 0⁻¹ = i(0) = 1 ≠ 0.');
        } else {
            verdict.textContent = msg('仮定を満たす例', 'Assumptions met');
            reason.textContent = msg('この例では 0⁻¹ = i(0) = 0。', 'In this example, 0⁻¹ = i(0) = 0.');
        }
        const calc = 't = i(0) = ' + t + msg('、', ', ') + 'i(t) = i(' + t + ') = ' + it;
        steps.textContent = calc + (it === 0 ? msg('。証明の A2 が成り立つ。', '. Step A2 holds.') :
            msg(' ≠ 0。証明の A2 が成り立たない。', ' ≠ 0. Step A2 fails.'));
        listLaws(list, laws, required);
        showProof(counter);
    }
    function setExample(useCounter) {
        involution.checked = !useCounter;
        zero.value = useCounter ? '1' : '0';
        one.value = '1';
        refresh();
    }
    controls.addEventListener('change', refresh);
    preset.addEventListener('click', () => {
        if (involution.checked || zero.value !== '1' || one.value !== '1') setExample(true);
    });
    reset.addEventListener('click', () => { setExample(false); details.open = false; });
    document.getElementById('resetAllButton')?.addEventListener('click', () => {
        setExample(false);
        details.open = false;
    });
    refresh();
    return root;
}

// Match the actual declarations and target, independently of the page ID.
// In particular, never offer this exercise for unrelated InvZero theorems.
export function installMeadowLab(order, byId) {
    if (document.getElementById('meadow-invzero-lab') || typeof window.runMizarCheck !== 'function') return;
    const badge = document.querySelector('.mizar-proof-status[data-theorem="InvZero"]');
    if (!badge) return;
    const editors = order.map(id => byId[id]);
    const idx = Number(badge.dataset.block) - 1;
    const norm = s => s.replace(/::[^\n]*/g, '').replace(/\s+/g, ' ').trim();
    const code = editors.map(e => norm(e.state.doc.toString()));
    if (idx < 15 || code[idx] !== "theorem InvZero: for M being MeadowStr st the carrier of M is non empty & M is meadow-add-associative & M is meadow-add-commutative & M is meadow-add-zero & M is meadow-add-inverse & M is meadow-distributive & M is meadow-involutive & M is meadow-ril holds (the InvF of M).(the ZeroF of M) = the ZeroF of M proof let M be MeadowStr; assume A1: the carrier of M is non empty & M is meadow-add-associative & M is meadow-add-commutative & M is meadow-add-zero & M is meadow-add-inverse & M is meadow-distributive & M is meadow-involutive & M is meadow-ril; reconsider D = the carrier of M as non empty set by A1; reconsider i = the InvF of M as UnOp of D; reconsider o = the ZeroF of M as Element of D; reconsider t = i.o as Element of M; set m = the multF of M; A2: i.t = o by A1,DefInvInv; A3: m.(t,o) = o by A1,MultZero; A4: m.(t,m.(t,i.t)) = t by A1,DefRil; thus thesis by A2,A3,A4; end;") return;
    const definitions = proof.slice(proof.indexOf('definition'), proof.indexOf('theorem InvZeroCounterexample:'));
    if (code.slice(1, 15).join(' ') !== norm(definitions)) return;
    const wrapper = editors[idx].dom.closest('.mizarWrapper');
    let target = wrapper;
    const section = wrapper.closest('.level4');
    const heading = section?.nextElementSibling;
    if (heading && /^2\.3\.2(?:\s|$)/.test(heading.textContent.trim()) && heading.nextElementSibling?.matches('.level4')) {
        target = heading.nextElementSibling;
        target.append(build());
    } else if (target) target.after(build());
}
