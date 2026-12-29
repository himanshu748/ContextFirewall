"""The HF response must yield exactly one usable vector per input."""

import pytest

from app.cognee_runtime.hf_embeddings import HFRouterEmbeddingEngine


@pytest.fixture
def engine(monkeypatch):
    monkeypatch.setattr(HFRouterEmbeddingEngine, "get_tokenizer", lambda self: None)
    return HFRouterEmbeddingEngine(dimensions=2)


@pytest.mark.parametrize(
    "data, expected",
    [
        ([0.5, -1], [[0.5, -1.0]]),
        ([[1, 2], [3, 4]], [[1.0, 2.0], [3.0, 4.0]]),
        ([[[1, 2], [2, 6]], [[7, 8]]], [[1.5, 4.0], [7.0, 8.0]]),
    ],
)
def test_embeddings_keep_input_order_and_pool_within_each_input(engine, data, expected):
    assert engine._parse(data, len(expected)) == expected


@pytest.mark.parametrize(
    "data, count",
    [
        (None, 1),
        ({"error": "not embeddings"}, 1),
        ([], 1),
        ([[]], 1),
        ([[1, 2]], 2),
        ([[1, 2], [3, 4]], 1),
        ([1, 2], 2),
        ([1, 2, 3], 1),
        ([[1, 2], [3]], 2),
        ([[[1, 2], [3]]], 1),
        ([[[[1, 2]]]], 1),
        ([0, True], 1),
        ([0, "1"], 1),
        ([[[1, 2], [3, None]]], 1),
        ([0, float("nan")], 1),
        ([[[1, float("inf")]]], 1),
        ([0, 10**400], 1),
        ([[[1e308, 2], [1e308, 3]]], 1),
    ],
)
def test_invalid_embeddings_raise_a_provider_error(engine, data, count):
    with pytest.raises(RuntimeError, match="HF embedding"):
        engine._parse(data, count)
