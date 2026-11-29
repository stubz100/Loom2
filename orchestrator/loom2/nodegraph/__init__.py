"""K0 (D210, D211; proto03 03 §3–§5, 07): the node graph — the AI as the shot's render engine.

A graph is a record of nodes; a node is one capability (a kind) with typed inputs and outputs, its properties, and its takes. The compiler
orders the nodes, fingerprints each one from its kind, its properties and what feeds it, and says which are done, stale or owed. The
runner makes the owed ones: a CPU node here, a GPU node as one job through the existing queue (the recipe kinds and the graph builders are
the implementations, nothing below the queue changes; rule 2, D2). G7: nothing in this package is named after a task — a task is a graph.
"""
from .compile import Planned, fingerprints, order, plan, validate
from .kinds import KINDS, Backend, Ctx, NodeKind
from .model import Graph, Node, Ref, Take, Value
from .run import load_graph, run, save_graph

__all__ = ["KINDS", "Backend", "Ctx", "Graph", "Node", "NodeKind", "Planned", "Ref", "Take", "Value", "fingerprints", "load_graph", "order", "plan", "run", "save_graph",
           "validate"]
