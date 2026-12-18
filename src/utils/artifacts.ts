import type { ArtifactItem } from '../types';

export function formatDuration(seconds?: number): string {
  if (!seconds || seconds < 1) return '1s';
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}m${secs}s`;
}

export function formatTimeLabel(timestamp: number, explicit?: string): string {
  if (explicit) return explicit;
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return '';
  if (diffMin < 60) return `${diffMin}分钟前`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}小时前`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}天前`;
  const d = new Date(timestamp);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function extractPreviewableArtifact(markdown: string, taskTitle: string): ArtifactItem | null {
  const htmlMatch = markdown.match(/```html\s*\n([\s\S]*?)```/i);
  if (htmlMatch && htmlMatch[1]?.trim()) {
    const code = htmlMatch[1].trim();
    const titleMatch = code.match(/<title>([^<]+)<\/title>/i);
    return {
      id: `art-${Date.now()}`,
      title: `${(titleMatch?.[1] || taskTitle).slice(0, 24)}.html`,
      language: 'html',
      code,
      createdAt: Date.now(),
    };
  }

  const svgMatch = markdown.match(/```svg\s*\n([\s\S]*?)```/i);
  if (svgMatch && svgMatch[1]?.trim()) {
    const svg = svgMatch[1].trim();
    const wrapped = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"/><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#111318;padding:24px;}svg{max-width:100%;height:auto;}</style></head><body>${svg}</body></html>`;
    return {
      id: `art-${Date.now()}`,
      title: `${taskTitle.slice(0, 24)}.svg`,
      language: 'svg',
      code: wrapped,
      createdAt: Date.now(),
    };
  }

  return null;
}
