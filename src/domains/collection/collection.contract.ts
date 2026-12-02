export interface AlbumProgress {
  ownedCards: number;
  totalCards: number;
  percentage: number;
}

export interface AlbumProgressReader {
  progressByAlbums(userId: string, albumIds: string[]): Promise<Map<string, AlbumProgress>>;
}
