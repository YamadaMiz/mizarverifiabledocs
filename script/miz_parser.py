#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
# SPDX-FileCopyrightText: 2024-2025 Yamada, M.
# --------------------------------------------------------------
#  miz_parser.py ――  Mizar 依存グラフ可視化
# --------------------------------------------------------------
#  theorem             : yellow   (Th…)
#  auto-theorem        : lavender (Th_auto…)
#  definition / auto   : teal     (Def… / Def_auto…)
#  lemma               : coral    (Lm…)
#  external article    : grey     (environ 節に列挙された語)
# --------------------------------------------------------------
from __future__ import annotations
import re
from bisect import bisect_right
import sys
from pathlib import Path
from typing import Iterable

import networkx as nx
# from pyvis.network import Network


# ─── 色定義 ──────────────────────────────────────────
COL_TH   = "#ffc107"
COL_AUTO = "#b39ddb"
COL_DEF  = "#17a2b8"
COL_LM   = "#ff7f50"
COL_EXT  = "#9e9e9e"

# ─── 基本正規表現 ──────────────────────────────────
COMMENT_RE   = re.compile(r"::.*?$", re.M)
THEOREM_RE   = re.compile(r"\btheorem\b(?:\s+([A-Za-z0-9_]+)\s*:)?", re.I)
DEF_HDR_RE   = re.compile(r"\bdefinition\b(?:\s+([A-Za-z0-9_]+)\s*:)?", re.I)

# Labels in definitions can be descriptive (means :DefInvInv:).
DEFINITION_LABEL = re.compile(
    r"\b(?:means|equals)\s*:\s*([A-Za-z][A-Za-z0-9_]*)\s*:"
    r"|:\s*((?:Def|Lm)[A-Za-z0-9_]*)\s*:"
    r"|^[ \t]*((?:Def|Lm)\d+)\s*:", re.I | re.M
)
STRUCTURE = re.compile(r"\bstruct\s*(?:\([^)]*\)\s*)?([A-Za-z][A-Za-z0-9_]*)\s*\(#", re.I)
REGISTRATION = re.compile(r"\bregistration\b", re.I)
REFERENCE = re.compile(r"\b(?:by|from)\s+([^;]+);", re.I)
TOKEN = re.compile(r"\b[A-Za-z][A-Za-z0-9_]*\b")

# Simple, unconditional registrations for a named constant.
IDENT = r"[A-Za-z][A-Za-z0-9_]*"
ATTRIBUTE = r"(?:non\s+)?[A-Za-z][A-Za-z0-9_-]*"
CLUSTER = re.compile(rf"\bcluster\s+({IDENT})\s*->\s*({ATTRIBUTE})\s*;")
ATTRIBUTE_DEF = re.compile(
    rf"\battr\s+({IDENT})\s+is\s+({ATTRIBUTE})\s+means\s*:\s*({IDENT})\s*:"
    r"([^;]+);"
)
WITNESS = re.compile(
    rf"\bex\s+({IDENT})\s+being\s+{IDENT}\s+st\s+\1\s+is\s+({ATTRIBUTE})"
    rf"\s+proof\s+take\s+({IDENT})\s*;\s*thus\s+thesis\s*;"
)
COL_REG = "#26865c"


def normalized(text):
    return " ".join(text.split())


def attribute_conditions(src):
    """Recognize only conjunctions of attributes on the same variable."""
    definitions = {}
    for variable, attribute, label, expression in ATTRIBUTE_DEF.findall(src):
        condition = re.compile(rf"{variable}\s+is\s+({ATTRIBUTE})")
        parts = [condition.fullmatch(term.strip()) for term in expression.split("&")]
        if all(parts):
            definitions[label] = (normalized(attribute), [normalized(p[1]) for p in parts])
    return definitions


def link_registrations(graph, bodies, definitions):
    # Only earlier registrations for the exact witness may justify a use.
    known = {}
    for name, body in bodies:
        node = graph.nodes[name]
        if "subject" in node:
            subject = node["subject"]
            attribute = node["attribute"]
            for label in list(graph.predecessors(name)):
                if label not in definitions:
                    continue
                target, conditions = definitions[label]
                if target == attribute:
                    for condition in conditions:
                        source = known.get((subject, condition))
                        if source and not graph.has_edge(source, name):
                            graph.add_edge(source, name, style="dashed")
            known[subject, attribute] = name
        elif node["color"] in (COL_TH, COL_AUTO):
            witness = WITNESS.search(body)
            if witness:
                source = known.get((witness[3], normalized(witness[2])))
                if source:
                    graph.add_edge(source, name, style="dashed")


# ─── environ から外部アーティクル抽出 ────────────────
def externals(txt: str) -> set[str]:
    m = re.search(r"\benviron\b(.*?)(?:\bbegin\b)", txt, re.I | re.S)
    return set() if not m else set(re.findall(r"[A-Z][A-Z0-9_]*", m[1]))


# ─── 1 つの .miz を依存グラフに変換 ───────────────────
def parse_mizar(path: Path) -> nx.DiGraph:
    src = COMMENT_RE.sub("", path.read_text(encoding="utf-8", errors="ignore"))
    ext_art = externals(src)
    # Removing comments preserves newlines and CodeMirror line numbers.
    starts = [0] + [m.end() for m in re.finditer(r"\n", src)]

    # Split at declarations so a registration's proof cannot be attributed
    # to the preceding theorem. Process implicit references after citations.
    headers = []
    for kind, pattern in [('th', THEOREM_RE), ('def', DEF_HDR_RE), ('registration', REGISTRATION)]:
        headers.extend((match.start(), kind, match) for match in pattern.finditer(src))
    headers.sort(key=lambda item: item[0])
    occupied = {match.group(1) for _, kind, match in headers if kind != 'registration'}
    labels = list(DEFINITION_LABEL.finditer(src))
    occupied.update(match.group(match.lastindex) for match in labels)
    occupied.update(STRUCTURE.findall(src))
    counters = {'Def': 0, 'Th': 0}

    def automatic(prefix):
        while True:
            counters[prefix] += 1
            name = f"{prefix}_auto{counters[prefix]}"
            if name not in occupied and prefix + str(counters[prefix]) not in occupied:
                return name

    markers = []
    registrations = {}
    for i, (start, kind, header) in enumerate(headers):
        stop = headers[i + 1][0] if i + 1 < len(headers) else len(src)
        if kind == 'registration':
            markers.append((start, None, None))
            for cluster in CLUSTER.finditer(src, header.end(), stop):
                key = f"Reg_{cluster.start()}"
                while key in occupied:
                    key += "_"
                registrations[key] = (cluster[1], normalized(cluster[2]))
                markers.append((cluster.start(), key, COL_REG))
        elif kind == 'th':
            name = header.group(1)
            markers.append((start, name or automatic('Th'), COL_TH if name else COL_AUTO))
        else:
            # Leave subsequent free-standing lemmas outside the definition.
            end = re.search(r'^end\s*;', src[header.end():stop], re.M)
            limit = header.end() + end.end() if end else stop
            named = bool(header.group(1) or DEFINITION_LABEL.search(src, header.end(), limit))
            if header.group(1):
                markers.append((start, header.group(1), COL_DEF))
            structure = STRUCTURE.search(src, header.end(), limit)
            if structure:
                markers.append((start, structure.group(1), COL_DEF))
            elif not named:
                markers.append((start, automatic('Def'), COL_DEF))
            elif not header.group(1):
                markers.append((start, None, None))

    for match in labels:
        name = match.group(match.lastindex)
        color = COL_LM if name.lower().startswith('lm') else COL_DEF
        markers.append((match.start(), name, color))
    markers.sort(key=lambda item: item[0])

    graph = nx.DiGraph()
    bodies = []
    for i, (start, name, color) in enumerate(markers):
        if name is None:
            continue
        stop = markers[i + 1][0] if i + 1 < len(markers) else len(src)
        body = src[start:stop]
        bodies.append((name, body))
        if name in registrations:
            subject, attribute = registrations[name]
            graph.add_node(name, label=subject + r"\n" + attribute, color=color,
                           subject=subject, attribute=attribute)
        else:
            graph.add_node(name, label=name, color=color)
        graph.nodes[name]["source_line"] = bisect_right(starts, start)
        for citation in REFERENCE.findall(body):
            for token in TOKEN.findall(citation):
                if token == name:
                    continue
                if token in ext_art and token not in graph:
                    graph.add_node(token, label=token, color=COL_EXT)
                if token in graph:
                    graph.add_edge(token, name)
    link_registrations(graph, bodies, attribute_conditions(src))
    return graph


# ─── 可視化 (HTML) ─────────────────────────────────
def visualize(G: nx.DiGraph, outfile: Path) -> None:
    net = Network(height="800px", width="100%", directed=True, notebook=False)
    net.from_nx(G)
    net.barnes_hut(gravity=-8000, central_gravity=0.5)

    for n in net.nodes:
        n.update({
            "value": max(nx.degree(G, n["id"]), 1),
            "shape": "circle",
            "font": {"vadjust": 0},
        })

    net.show(str(outfile))
    print(f"★ 生成完了: {outfile}")


# ─── CLI ────────────────────────────────────────────
def main(files: Iterable[str]) -> None:
    paths = [Path(p) for p in files]
    if not paths:
        print("usage: python miz_parser.py <file1.miz> [file2.miz ...]")
        sys.exit(1)

    for p in paths:
        if not p.exists():
            print(f"※ file not found: {p}")
            continue
        graph = parse_mizar(p)
        # visualize(graph, p.with_stem(p.stem + "_graph").with_suffix(".html"))


if __name__ == "__main__":
    main(sys.argv[1:])
