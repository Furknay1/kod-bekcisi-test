import type {
  AiEvidenceKind,
  AiVerdict,
  DependencyStatus,
  Ecosystem,
  Language,
  RiskLevel,
  SecretKind,
  SensitiveCategory,
  SignalId,
} from './types';

export interface Messages {
  title: string;
  level: Record<RiskLevel, string>;
  signalsHeading: string;
  noSignals: string;
  signal: Record<SignalId, string>;
  size: (lines: string, files: string) => string;
  testsMissing: (lines: string, files: string) => string;
  testsDeleted: (list: string) => string;
  category: Record<SensitiveCategory, string>;
  secret: Record<SecretKind, string>;
  secretNote: string;
  at: (file: string, line: string) => string;
  repeated: (lines: string, where: string) => string;
  ecosystem: Record<Ecosystem, string>;
  dependency: Record<DependencyStatus, (registry: string, days: string) => string>;
  daysAgo: (days: number, formatted: string) => string;
  dependencyNote: string;
  dependencyUnreachable: (list: string) => string;
  dependencyOverLimit: (checked: string, rest: string) => string;
  more: (count: string) => string;
  failed: (threshold: string) => string;
  details: string;
  filesChanged: string;
  lines: string;
  commits: string;
  author: string;
  branch: string;
  draft: string;
  fork: string;
  truncatedFiles: string;
  truncatedCommits: string;
  aiHeading: string;
  aiVerdict: Record<AiVerdict, string>;
  aiNone: string;
  multiplier: (factor: string) => string;
  evidence: Record<AiEvidenceKind, (detail: string, sha: string) => string>;
  moreCommits: (count: string) => string;
  updatedFor: (sha: string) => string;
}

export const messages: Record<Language, Messages> = {
  en: {
    title: 'Kod Bekçisi',
    level: { low: 'Low risk', medium: 'Medium risk', high: 'High risk' },
    signalsHeading: 'What raised the score',
    noSignals: 'No risk signals found.',
    signal: {
      size: 'Large change',
      tests: 'Tests',
      sensitive: 'Sensitive files',
      secrets: 'Possible secret',
      duplication: 'Repeated code',
      dependencies: 'New dependencies',
    },
    size: (lines, files) => `${lines} lines changed across ${files} files.`,
    testsMissing: (lines, files) => `${lines} lines of code added in ${files} files, and no test file changed.`,
    testsDeleted: (list) => `Test files deleted: ${list}.`,
    category: {
      auth: 'authentication',
      payment: 'payments',
      migration: 'database migrations',
      ci: 'CI workflows',
      infra: 'infrastructure',
      dependencies: 'dependencies',
      custom: 'marked sensitive in settings',
    },
    secret: {
      'aws-access-key': 'AWS access key',
      'github-token': 'GitHub token',
      'private-key': 'private key',
      'slack-token': 'Slack token',
      'stripe-key': 'Stripe live key',
      'google-api-key': 'Google API key',
      'anthropic-key': 'Anthropic API key',
      'openai-key': 'OpenAI API key',
      'generic-secret': 'hard-coded secret',
    },
    secretNote:
      'The value is not shown here. If it is real, revoke it: deleting it from the branch does not remove it from git history.',
    at: (file, line) => `${file} line ${line}`,
    repeated: (lines, where) => `${lines} lines repeated: ${where}`,
    ecosystem: { npm: 'npm', pypi: 'PyPI' },
    dependency: {
      missing: (registry) => `does not exist on ${registry}`,
      'maybe-private': (registry) =>
        `not on public ${registry}; if it is a private package, add it to \`private-packages\` in the settings`,
      new: (registry, days) => `first published on ${registry} ${days}`,
    },
    daysAgo: (days, formatted) => (days === 0 ? 'today' : days === 1 ? 'yesterday' : `${formatted} days ago`),
    dependencyNote:
      'A package that does not exist cannot be installed. AI tools sometimes invent package names, and anyone can register such a name with harmful code.',
    dependencyUnreachable: (list) => `Could not reach the package registry for ${list}; not checked.`,
    dependencyOverLimit: (checked, rest) => `Only the first ${checked} new dependencies were checked; ${rest} more were not.`,
    more: (count) => `and ${count} more`,
    failed: (threshold) => `This check is marked as failed because the risk reached ${threshold}.`,
    details: 'Pull request details',
    filesChanged: 'Files changed',
    lines: 'Lines',
    commits: 'Commits',
    author: 'Author',
    branch: 'Branch',
    draft: 'This pull request is a draft.',
    fork: 'This pull request comes from a fork.',
    truncatedFiles: 'GitHub returned only part of the file list (API limit); the review covers the files it returned.',
    truncatedCommits: 'GitHub returned only part of the commit list (API limit).',
    aiHeading: 'Written with AI?',
    aiVerdict: { yes: 'Yes', likely: 'Likely', no: 'No sign of it' },
    aiNone: 'No known AI tool left a trace; that does not prove a person wrote it.',
    multiplier: (factor) => `score ×${factor}`,
    evidence: {
      'bot-author': (detail) => `pull request opened by ${detail}`,
      'commit-author': (detail, sha) => `commit ${sha} authored by ${detail}`,
      'co-author': (detail, sha) => `commit ${sha}: ${detail}`,
      'commit-message': (detail, sha) => `commit ${sha} message: ${detail}`,
      branch: (detail) => `branch name ${detail}`,
      'pr-body': (detail) => `pull request description: ${detail}`,
    },
    moreCommits: (count) => `(and ${count} more commits)`,
    updatedFor: (sha) => `Updated for commit ${sha}`,
  },
  tr: {
    title: 'Kod Bekçisi',
    level: { low: 'Düşük risk', medium: 'Orta risk', high: 'Yüksek risk' },
    signalsHeading: 'Puanı yükseltenler',
    noSignals: 'Belirgin bir risk sinyali bulunmadı.',
    signal: {
      size: 'Büyük değişiklik',
      tests: 'Testler',
      sensitive: 'Hassas dosyalar',
      secrets: 'Olası gizli bilgi',
      duplication: 'Tekrar eden kod',
      dependencies: 'Yeni bağımlılıklar',
    },
    size: (lines, files) => `${files} dosyada ${lines} satır değişti.`,
    testsMissing: (lines, files) => `${files} dosyaya ${lines} satır kod eklendi, hiçbir test dosyası değişmedi.`,
    testsDeleted: (list) => `Silinen test dosyaları: ${list}.`,
    category: {
      auth: 'kimlik doğrulama',
      payment: 'ödeme',
      migration: 'veritabanı göçleri',
      ci: 'CI iş akışları',
      infra: 'altyapı',
      dependencies: 'bağımlılıklar',
      custom: 'ayarlarda hassas işaretlenenler',
    },
    secret: {
      'aws-access-key': 'AWS erişim anahtarı',
      'github-token': 'GitHub token',
      'private-key': 'özel anahtar',
      'slack-token': 'Slack token',
      'stripe-key': 'Stripe canlı anahtarı',
      'google-api-key': 'Google API anahtarı',
      'anthropic-key': 'Anthropic API anahtarı',
      'openai-key': 'OpenAI API anahtarı',
      'generic-secret': 'koda gömülü gizli değer',
    },
    secretNote:
      'Değer burada gösterilmiyor. Gerçekse iptal edin: daldan silmek, değeri git geçmişinden silmez.',
    at: (file, line) => `${file} satır ${line}`,
    repeated: (lines, where) => `${lines} satır tekrar ediyor: ${where}`,
    ecosystem: { npm: 'npm', pypi: 'PyPI' },
    dependency: {
      missing: (registry) => `${registry} üzerinde böyle bir paket yok`,
      'maybe-private': (registry) =>
        `herkese açık ${registry} üzerinde yok; özel bir paketse ayarlarda \`private-packages\` listesine ekleyin`,
      new: (registry, days) => `${registry} üzerinde ilk kez ${days} yayımlanmış`,
    },
    daysAgo: (days, formatted) => (days === 0 ? 'bugün' : days === 1 ? 'dün' : `${formatted} gün önce`),
    dependencyNote:
      'Var olmayan bir paket kurulamaz. YZ araçları bazen paket adı uydurur ve böyle bir adı herkes zararlı kodla kaydedebilir.',
    dependencyUnreachable: (list) => `Paket kaydına ulaşılamadı, kontrol edilmedi: ${list}.`,
    dependencyOverLimit: (checked, rest) => `Yalnızca ilk ${checked} yeni bağımlılık kontrol edildi; ${rest} tanesi edilmedi.`,
    more: (count) => `ve ${count} tane daha`,
    failed: (threshold) => `Risk ${threshold} eşiğine ulaştığı için bu kontrol başarısız olarak işaretlendi.`,
    details: 'PR bilgileri',
    filesChanged: 'Değişen dosya',
    lines: 'Satır',
    commits: 'Commit',
    author: 'Yazar',
    branch: 'Dal',
    draft: 'Bu PR taslak durumunda.',
    fork: "Bu PR bir fork'tan geliyor.",
    truncatedFiles: 'GitHub dosya listesinin yalnızca bir kısmını döndürdü (API sınırı); inceleme dönen dosyaları kapsıyor.',
    truncatedCommits: 'GitHub commit listesinin yalnızca bir kısmını döndürdü (API sınırı).',
    aiHeading: 'YZ ile mi yazılmış?',
    aiVerdict: { yes: 'Evet', likely: 'Muhtemelen', no: 'İz bulunamadı' },
    aiNone: 'Bilinen bir YZ aracı iz bırakmamış; bu, bir insanın yazdığını kanıtlamaz.',
    multiplier: (factor) => `puan ×${factor}`,
    evidence: {
      'bot-author': (detail) => `PR'ı ${detail} açtı`,
      'commit-author': (detail, sha) => `${sha} commit'inin yazarı ${detail}`,
      'co-author': (detail, sha) => `${sha} commit'i: ${detail}`,
      'commit-message': (detail, sha) => `${sha} commit mesajı: ${detail}`,
      branch: (detail) => `dal adı ${detail}`,
      'pr-body': (detail) => `PR açıklaması: ${detail}`,
    },
    moreCommits: (count) => `(ve ${count} commit daha)`,
    updatedFor: (sha) => `${sha} commit'i için güncellendi`,
  },
};

export function parseLanguage(value: string): Language | null {
  const v = value.trim().toLowerCase();
  if (v === '' || v === 'en') return 'en';
  if (v === 'tr') return 'tr';
  return null;
}
