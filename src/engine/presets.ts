export interface DemoPreset {
  id: string;
  label: string;
  subtitle: string;
  text: string;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: 'medical-ai',
    label: 'Clinical AI Review (Mixed Findings)',
    subtitle: '2 Verified · 1 Year Mismatch · 1 Retracted · 2 Hallucinated',
    text: `Recent advances in transformer architectures have enabled rapid clinical text summarization and biomedical literature synthesis (Vaswani et al., 2017). Large-scale clinical benchmarks further demonstrate that retrieval-augmented language models reduce factual errors in medical question answering (Lewis et al., 2020).

However, earlier high-profile studies claiming hydroxychloroquine reduced mortality in hospitalized COVID-19 patients were subsequently withdrawn due to data integrity concerns (Mehra et al., 2020). Furthermore, some AI-generated drafts cite non-existent longitudinal cardiology trials claiming 99.4% autonomous diagnostic accuracy (Kovacs & Patel, 2024) or fabricated neural-biomarker frameworks (Sterling, 2025). Finally, deep residual learning remains foundational for medical imaging segmentation, though often misdated in student drafts (He et al., 2018).

References
Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., Kaiser, L., & Polosukhin, I. (2017). Attention Is All You Need. Advances in Neural Information Processing Systems. https://doi.org/10.48550/arXiv.1706.03762
Lewis, P., Perez, E., Piktus, A., Petroni, F., Karpukhin, V., Goyal, N., & Kiela, D. (2020). Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks. NeurIPS. https://doi.org/10.48550/arXiv.2005.11401
Mehra, M. R., Desai, S. S., Ruschitzka, F., & Patel, A. N. (2020). Hydroxychloroquine or chloroquine with or without a macrolide for treatment of COVID-19: a multinational registry analysis. The Lancet. https://doi.org/10.1016/S0140-6736(20)31180-6
He, K., Zhang, X., Ren, S., & Sun, J. (2018). Deep Residual Learning for Image Recognition. IEEE Conference on Computer Vision and Pattern Recognition. https://doi.org/10.1109/CVPR.2016.90
Kovacs, M., & Patel, R. (2024). Autonomous Transformer Cardiology: A 10-Year Multi-Center Clinical Trial of Zero-Error ECG Triage. New England Journal of Digital Medicine, 18(4), 201-219.
Sterling, E. V. (2025). Quantum Neuro-Symbolic Biomarkers for Instant Sepsis Prediction in ICU Patients. Nature Clinical AI Systems, 9(2), 44-58.`,
  },
  {
    id: 'ml-rag',
    label: 'AI & LLM Research Draft',
    subtitle: 'Tests BERT, LoRA, and a fabricated arXiv citation',
    text: `Pre-trained bidirectional transformers established strong baselines across natural language understanding benchmarks (Devlin et al., 2019). Parameter-efficient fine-tuning via low-rank adaptation significantly lowers memory overhead when adapting billion-parameter models (Hu et al., 2021). Conversely, unverified drafts frequently invent hybrid benchmarks such as HyperGraph-ZeroShot-LLM (Chen & Morales, 2024).

References
Devlin, J., Chang, M. W., Lee, K., & Toutanova, K. (2019). BERT: Pre-training of Deep Bidirectional Transformers for Language Understanding. NAACL-HLT. https://doi.org/10.18653/v1/N19-1423
Hu, E. J., Shen, Y., Wallis, P., Allen-Zhu, Z., Li, Y., Wang, S., Wang, L., & Chen, W. (2021). LoRA: Low-Rank Adaptation of Large Language Models. ICLR. https://doi.org/10.48550/arXiv.2106.09685
Chen, L., & Morales, D. (2024). HyperGraph-ZeroShot-LLM: Provably Hallucination-Free Reasoning at Sub-Millisecond Latency. Journal of Synthetic Cognition, 14(1), 1-19.`,
  },
  {
    id: 'climate-clean',
    label: 'Clean Verified Literature Review',
    subtitle: 'All peer-reviewed references with official DOIs',
    text: `Global warming projections indicate accelerating impacts on ocean heat content and extreme precipitation events across vulnerable regions (Masson-Delmotte et al., 2021). Quantifying planetary boundaries provides a science-based framework for assessing Earth system stability (Rockstrom et al., 2009).

References
Rockstrom, J., Steffen, W., Noone, K., Persson, A., Chapin, F. S., Lambin, E. F., & Foley, J. A. (2009). A safe operating space for humanity. Nature, 461(7263), 472-475. https://doi.org/10.1038/461472a
Steffen, W., Richardson, K., Rockstrom, J., Cornell, S. E., Fetzer, I., Bennett, E. M., & Sorlin, S. (2015). Planetary boundaries: Guiding human development on a changing planet. Science, 347(6223). https://doi.org/10.1126/science.1259855`,
  },
];
