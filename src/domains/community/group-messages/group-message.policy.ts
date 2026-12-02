const BLOCKED_PATTERNS: readonly RegExp[] = [
  /(?:\+?55[\s.-]?)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}/,
  /\b(?:whats\s?app|whats|wpp|zap|zapzap|telegram)\b/i,
  /\bpix\b/i,
  /\btransfer[eê]ncia\b/i,
  /\b(?:pago|pagar|pagamento|paga)\s+(?:por\s+fora|direto)\b/i,
];

const normalize = (content: string) => content.normalize('NFC');

export function violatesPlatformRules(content: string): boolean {
  const text = normalize(content);
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(text));
}
