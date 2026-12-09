export const toolCatalog = [
  {
    id: "text-metrics",
    name: "文本统计",
    description: "统计附件文本的行数、非空段落、字符数和中文字符数。",
    method: "measure_text",
  },
  {
    id: "markdown-outline",
    name: "Markdown 大纲",
    description: "提取文档各级标题和行号，跳过代码围栏。",
    method: "outline_markdown",
  },
  {
    id: "table-preview",
    name: "表格摘要",
    description: "从制表符分隔的文本提取列名、行数和前五行。",
    method: "summarize_tsv",
  },
];
