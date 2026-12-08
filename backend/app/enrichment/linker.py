"""Cross-AI knowledge graph linker using IDF-weighted entity overlap and TF-IDF cosine similarity."""

import math
import re
from collections import Counter, defaultdict

from app.models.schemas import ConversationLink, UnifiedConversation

TOKEN_RE = re.compile(r"[a-zA-Zа-яА-ЯёЁ0-9][a-zA-Zа-яА-ЯёЁ0-9._-]{2,}")

TEXT_STOPWORDS: set[str] = {
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "have", "has",
    "you", "your", "can", "will", "not", "use", "using", "into", "about", "what", "how",
    "для", "как", "что", "это", "или", "при", "все", "его", "она", "они", "так", "уже",
    "если", "надо", "нужно", "можно", "через", "после", "только", "чтобы", "есть", "быть",
    "сессия", "теме", "ключевые", "технологии", "объекты", "запрос",
}


class GraphLinker:
    """Compute entity_overlap and lightweight TF-IDF semantic edges between conversations."""

    def __init__(
        self,
        *,
        entity_weight_threshold: float = 0.16,
        semantic_threshold: float = 0.24,
        max_semantic_neighbors: int = 5,
    ) -> None:
        self.entity_weight_threshold = entity_weight_threshold
        self.semantic_threshold = semantic_threshold
        self.max_semantic_neighbors = max_semantic_neighbors

    def build_links(self, conversations: list[UnifiedConversation]) -> list[ConversationLink]:
        """Compute deduplicated entity_overlap and semantic links across all conversations."""
        if len(conversations) < 2:
            return []

        links: list[ConversationLink] = []
        links.extend(self._build_entity_links(conversations))
        links.extend(self._build_semantic_links(conversations))
        return links

    def _build_entity_links(self, conversations: list[UnifiedConversation]) -> list[ConversationLink]:
        n_docs = len(conversations)
        conv_entities: dict[str, dict[str, str]] = {}
        df: Counter[str] = Counter()

        for conv in conversations:
            norm_map: dict[str, str] = {}
            for ent in conv.entities:
                norm = " ".join(ent.lower().split())
                if norm and norm not in norm_map:
                    norm_map[norm] = ent
            conv_entities[conv.id] = norm_map
            for norm in norm_map:
                df[norm] += 1

        idf = {
            norm: math.log((n_docs + 1.0) / (freq + 1.0)) + 0.5
            for norm, freq in df.items()
        }

        # Inverted index avoids O(N^2) comparisons over unrelated pairs
        by_entity: dict[str, list[str]] = defaultdict(list)
        for cid, norm_map in conv_entities.items():
            for norm in norm_map:
                by_entity[norm].append(cid)

        candidate_pairs: set[tuple[str, str]] = set()
        for cids in by_entity.values():
            if len(cids) > 200:
                continue
            for i in range(len(cids)):
                for j in range(i + 1, len(cids)):
                    a, b = cids[i], cids[j]
                    candidate_pairs.add((a, b) if a < b else (b, a))

        # Generic singletons (>60% of corpus) should not link conversations by themselves
        common_cutoff = max(2, int(n_docs * 0.6))
        links: list[ConversationLink] = []

        for src, dst in sorted(candidate_pairs):
            map_a = conv_entities[src]
            map_b = conv_entities[dst]
            shared_norms = sorted(set(map_a) & set(map_b))
            if not shared_norms:
                continue

            if len(shared_norms) == 1 and n_docs >= 5 and df[shared_norms[0]] > common_cutoff:
                continue

            union_norms = set(map_a) | set(map_b)
            shared_score = sum(idf[n] for n in shared_norms)
            union_score = sum(idf[n] for n in union_norms) or 1.0
            weight = round(min(1.0, shared_score / union_score), 4)

            if weight < self.entity_weight_threshold and len(shared_norms) < 2:
                continue

            links.append(
                ConversationLink(
                    source_id=src,
                    target_id=dst,
                    link_type="entity_overlap",
                    weight=weight,
                    shared_entities=[map_a[n] for n in shared_norms],
                )
            )
        return links

    def _build_semantic_links(self, conversations: list[UnifiedConversation]) -> list[ConversationLink]:
        """Pure-Python TF-IDF cosine similarity across title, summary, tags, and user excerpts."""
        n_docs = len(conversations)
        docs_tokens: dict[str, Counter[str]] = {}
        df: Counter[str] = Counter()

        for conv in conversations:
            user_snippet = " ".join(
                m.content[:500] for m in conv.messages if m.role == "user"
            )[:1500]
            blob = " ".join(
                [
                    conv.title,
                    conv.summary or "",
                    conv.subdomain or "",
                    " ".join(conv.tags),
                    " ".join(conv.entities),
                    user_snippet,
                ]
            ).lower()
            tokens = [
                t for t in TOKEN_RE.findall(blob)
                if t not in TEXT_STOPWORDS and not t.isdigit()
            ]
            if not tokens:
                continue
            counts = Counter(tokens)
            docs_tokens[conv.id] = counts
            for tok in counts:
                df[tok] += 1

        if len(docs_tokens) < 2:
            return []

        vectors: dict[str, dict[str, float]] = {}
        for cid, counts in docs_tokens.items():
            total = sum(counts.values()) or 1
            vec: dict[str, float] = {}
            norm_sq = 0.0
            for tok, cnt in counts.items():
                # Skip hapax terms (df == 1) and overly ubiquitous terms (>75%)
                if df[tok] < 2 or (n_docs >= 6 and df[tok] > n_docs * 0.75):
                    continue
                tf = cnt / total
                idf = math.log((n_docs + 1.0) / (df[tok] + 1.0)) + 1.0
                val = tf * idf
                vec[tok] = val
                norm_sq += val * val
            if norm_sq > 0:
                inv_norm = 1.0 / math.sqrt(norm_sq)
                vectors[cid] = {tok: val * inv_norm for tok, val in vec.items()}

        # Compute cosine similarities via inverted token index
        postings: dict[str, list[str]] = defaultdict(list)
        for cid, vec in vectors.items():
            for tok in vec:
                postings[tok].append(cid)

        pair_scores: dict[tuple[str, str], float] = defaultdict(float)
        for tok, cids in postings.items():
            for i in range(len(cids)):
                a = cids[i]
                va = vectors[a][tok]
                for j in range(i + 1, len(cids)):
                    b = cids[j]
                    pair = (a, b) if a < b else (b, a)
                    pair_scores[pair] += va * vectors[b][tok]

        # Keep top-K semantic neighbors per conversation above threshold
        per_node: dict[str, list[tuple[float, str, str]]] = defaultdict(list)
        for (src, dst), sim in pair_scores.items():
            if sim >= self.semantic_threshold:
                score = round(min(1.0, sim), 4)
                per_node[src].append((score, src, dst))
                per_node[dst].append((score, src, dst))

        selected_pairs: dict[tuple[str, str], float] = {}
        for cid, candidates in per_node.items():
            candidates.sort(key=lambda item: item[0], reverse=True)
            for score, src, dst in candidates[: self.max_semantic_neighbors]:
                selected_pairs[(src, dst)] = max(selected_pairs.get((src, dst), 0.0), score)

        return [
            ConversationLink(
                source_id=src,
                target_id=dst,
                link_type="semantic",
                weight=score,
                shared_entities=[],
            )
            for (src, dst), score in sorted(selected_pairs.items())
        ]
