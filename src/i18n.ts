import type { Language } from './types';

export interface Messages {
  title: string;
  filesChanged: string;
  lines: string;
  commits: string;
  author: string;
  branch: string;
  draft: string;
  fork: string;
  truncatedFiles: string;
  truncatedCommits: string;
  comingSoon: string;
  updatedFor: (sha: string) => string;
}

export const messages: Record<Language, Messages> = {
  en: {
    title: 'Kod Bekçisi',
    filesChanged: 'Files changed',
    lines: 'Lines',
    commits: 'Commits',
    author: 'Author',
    branch: 'Branch',
    draft: 'This pull request is a draft.',
    fork: 'This pull request comes from a fork.',
    truncatedFiles: 'GitHub returned only part of the file list (API limit); the review covers the files it returned.',
    truncatedCommits: 'GitHub returned only part of the commit list (API limit).',
    comingSoon: 'Risk scoring and AI-authorship detection are coming in the next release.',
    updatedFor: (sha) => `Updated for commit ${sha}`,
  },
  tr: {
    title: 'Kod Bekçisi',
    filesChanged: 'Değişen dosya',
    lines: 'Satır',
    commits: 'Commit',
    author: 'Yazar',
    branch: 'Dal',
    draft: 'Bu PR taslak durumunda.',
    fork: "Bu PR bir fork'tan geliyor.",
    truncatedFiles: 'GitHub dosya listesinin yalnızca bir kısmını döndürdü (API sınırı); inceleme dönen dosyaları kapsıyor.',
    truncatedCommits: 'GitHub commit listesinin yalnızca bir kısmını döndürdü (API sınırı).',
    comingSoon: 'Risk puanı ve YZ yazarlık tespiti bir sonraki sürümde geliyor.',
    updatedFor: (sha) => `${sha} commit'i için güncellendi`,
  },
};

export function parseLanguage(value: string): Language | null {
  const v = value.trim().toLowerCase();
  if (v === '' || v === 'en') return 'en';
  if (v === 'tr') return 'tr';
  return null;
}
