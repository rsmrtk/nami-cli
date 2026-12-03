> General knowledge, not measured on your systems. Versions, prices and limits change: verify before acting, and never quote a figure from here as a measurement.

# Serving and GPU essentials
- **Memory**: weights + KV cache + activations. KV cache grows with context length and concurrency and is usually what limits batch size.
- **Quantisation** (INT8/INT4/FP8): shrinks memory and raises throughput; costs some quality: measure on your eval set.
- **Batching**: continuous batching raises throughput; larger batches raise per-request latency. Choose by the latency target.
- **Prefix/prompt caching**: helps when requests share long prefixes (system prompts); RAG contexts differ per request, so expect less than the best case.
- **GPU sharing**: MIG/time-slicing for small models; dedicated GPUs for large ones; check isolation and noisy-neighbour effects.
- **Autoscaling**: scale on queue depth or in-flight requests; model load time (minutes) means pre-warm capacity or accept cold-start latency.
- **Spot GPUs**: only with checkpointing/stateless replicas and a fallback.
- **Evaluation**: offline set + online canary; track quality, latency percentiles, cost per request, and failure/refusal rates.
- **Embeddings/RAG**: embedding model change = re-embed everything; chunking, retrieval recall and reranking dominate answer quality.
- **Not measured unless a tool returned it**: GPU utilisation, model latency, drift, training status.
