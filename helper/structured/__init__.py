"""M2 in-memory structured detection; no HTTP scan interface."""

from .engine import analyse, detect, merge_findings, score_findings

__all__ = ["analyse", "detect", "merge_findings", "score_findings"]
