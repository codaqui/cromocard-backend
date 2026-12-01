const LIKE_SPECIAL_CHARACTERS = /[\\%_]/g;

export function escapeLikePattern(term: string): string {
  return term.replace(LIKE_SPECIAL_CHARACTERS, (char) => `\\${char}`);
}

export function containsInsensitive(term: string) {
  return { contains: escapeLikePattern(term), mode: 'insensitive' as const };
}
