export function analysisOf(sources: { key: string; text: string }[], primary: boolean) {
  const refs = sources
    .slice(0, 2)
    .map(s => ({ source: s.key, quote: s.text, role: '支持', measurement: '' }))
  const body = primary
    ? {
        findings: [],
        facets: sources.map(s => ({
          source: s.key,
          quote: s.text,
          concept: '生活需求',
          condition: '',
          probe: '仅为检索线索',
        })),
      }
    : {
        findings: [
          {
            title: '比对同一类观测',
            explanation: '待核对条件。',
            check: '确认发生地点。',
            label: '',
            direction: '先调查',
            unit: '',
            references: refs,
          },
        ],
      }
  return { model: '测试替身', usage: { input: 3, output: 4 }, body }
}
