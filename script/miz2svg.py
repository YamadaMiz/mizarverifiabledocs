#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-2.0-or-later
# SPDX-FileCopyrightText: 2024-2025 Yamada, M.

"""Draw Mizar dependencies, with unconnected declarations in reading order."""
import math
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import networkx as nx

from miz_parser import parse_mizar


SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)
FONT = "Arial"
FONT_SIZE = 16
PAGE_WIDTH = 640


def draw_component(graph, direction):
    dot = nx.nx_pydot.to_pydot(graph).to_string()
    result = subprocess.run(
        ["dot", "-Tsvg", "-Grankdir=" + direction, "-Gnodesep=0.22",
         "-Granksep=0.42", "-Gbgcolor=transparent", "-Nshape=box",
         "-Nstyle=rounded,filled", "-Nfillcolor=white", "-Npenwidth=1.6",
         "-Nfontname=" + FONT, "-Nfontsize=" + str(FONT_SIZE),
         "-Nfontcolor=#142e40", "-Ecolor=#476477", "-Earrowsize=0.75"],
        input=dot.encode("utf-8"), stdout=subprocess.PIPE, check=True
    )
    svg = ET.fromstring(result.stdout)
    _, _, width, height = map(float, svg.get("viewBox").split())
    return width, height, svg.find(f"{{{SVG}}}g")


def dependency_panels(graph):
    for nodes in nx.weakly_connected_components(graph):
        if len(nodes) == 1 and graph.degree(next(iter(nodes))) == 0:
            continue
        component = graph.subgraph(nodes).copy()
        panel = draw_component(component, "TB")
        if panel[0] > PAGE_WIDTH:
            horizontal = draw_component(component, "LR")
            if horizontal[0] < panel[0]:
                panel = horizontal
        yield panel


def draw_grid(root, graph, names, width, y):
    # Use the longest identifier to choose a common cell width.
    cell_width = max(150, max(len(graph.nodes[name]["label"]) for name in names) * 10 + 32)
    columns = min(4, len(names), max(1, int(width // cell_width)))
    rows = math.ceil(len(names) / columns)
    step = width / columns
    for index, name in enumerate(names):
        row, column = divmod(index, columns)
        x = column * step
        top = y + row * 52
        group = ET.SubElement(root, "g", {"class": "node"})
        ET.SubElement(group, "title").text = name
        ET.SubElement(group, "rect", {
            "x": str(x + 6), "y": str(top + 5), "width": str(step - 12),
            "height": "40", "rx": "9", "fill": "white",
            "stroke": graph.nodes[name]["color"], "stroke-width": "1.6"
        })
        ET.SubElement(group, "text", {
            "x": str(x + step / 2), "y": str(top + 31), "text-anchor": "middle",
            "font-family": FONT + ", sans-serif", "font-size": str(FONT_SIZE),
            "fill": "#142e40"
        }).text = graph.nodes[name]["label"].replace(r"\n", " / ")
    return y + rows * 52


def presentation_panels(graph):
    # Keep the theorem graph readable. Repeat labels at the boundaries of
    # registration panels instead of shrinking the entire figure.
    ordinary = nx.DiGraph()
    registrations = nx.DiGraph()
    inferred = nx.DiGraph()
    conclusions = {target for _, target, data in graph.edges(data=True)
                   if data.get("style") == "dashed"}
    for source, target, edge in graph.edges(data=True):
        if target in conclusions:
            section = inferred
        elif "subject" in graph.nodes[target]:
            section = registrations
        else:
            section = ordinary
        section.add_node(source, **graph.nodes[source])
        section.add_node(target, **graph.nodes[target])
        section.add_edge(source, target, **edge)
    yield from dependency_panels(ordinary)
    yield from dependency_panels(inferred)
    # Group proofs by their registered subject, keeping source order.
    subjects = {}
    for key, data in graph.nodes(data=True):
        if "subject" in data and key in registrations and registrations.in_degree(key):
            subjects.setdefault(data["subject"], []).append(key)
    for keys in subjects.values():
        for start in range(0, len(keys), 3):
            group = keys[start:start + 3]
            edges = list(registrations.in_edges(group))
            yield from dependency_panels(registrations.edge_subgraph(edges))


def render(graph):
    panels = list(presentation_panels(graph))
    names = list(nx.isolates(graph))
    longest = max((len(graph.nodes[name]["label"]) for name in names), default=0)
    width = max([PAGE_WIDTH, longest * 10 + 32] + [panel[0] for panel in panels])
    root = ET.Element("svg", {"role": "img", "aria-label": "Mizar dependencies"})
    y = 6
    for panel_width, height, panel in panels:
        # Graphviz restarts node and edge IDs for each component.
        for element in panel.iter():
            element.attrib.pop("id", None)
        offset = (width - panel_width) / 2
        group = ET.SubElement(root, "g", {"transform": f"translate({offset} {y})"})
        group.append(panel)
        y += height + 14
    if names:
        y = draw_grid(root, graph, names, width, y)
    # Annotate both Graphviz components and the grid, including repeated nodes.
    for group in root.iter():
        if group.get("class") != "node":
            continue
        title = next((child for child in group if child.tag.split("}")[-1] == "title"), None)
        if title is None or title.text not in graph:
            continue
        line = graph.nodes[title.text].get("source_line")
        if line:
            group.set("data-mizar-line", str(line))
    root.set("viewBox", f"0 0 {width} {y + 6}")
    root.set("width", f"{width}pt")
    root.set("height", f"{y + 6}pt")
    if not panels:
        root.set("xmlns", SVG)
    return ET.tostring(root, encoding="utf-8")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: miz2svg.py <file.miz>")
    sys.stdout.buffer.write(render(parse_mizar(Path(sys.argv[1]))))
